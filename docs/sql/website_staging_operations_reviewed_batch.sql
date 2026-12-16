-- Isolated website staging only. Exact remaining lock #1,2,3,4,6,7,11,12,15.
-- Selected source-only baseline prerequisites and full reviewed operations/legacy migrations.
-- scripts/fixtures/owner_pro_supabase_baseline.sql eaceb8968ad4854d5b942149193005cac267ff4c
-- supabase/migrations/20261130022055_owner_professional_operations.sql b4b08d3f001e1de8fcd8b0ce5981315feb556db5
-- supabase/migrations/20261130030647_owner_professional_legacy_cash_reopen.sql 954521affbae2f8cdf6655f2222556a6d7b04843
-- supabase/owner_expense_delete_candidate.sql f4c3504d20c56f94bf6c111489d1474ab2a1b7b4
-- supabase/owner_historical_reference_correction_candidate.sql 080b38e8c0a795cb9fde568666d75e7d1700babf
-- supabase/owner_manual_cashbook_correction_candidate.sql 4629794878091661fa7b294723a123d4217ce785
-- supabase/owner_expense_payment_correction_candidate.sql 0750f86c06fee4bfa9c551411efd3f908c09ec0d
-- supabase/owner_accounting_review_candidate.sql 1422f7a3990e0dbd49cdf684ceb74b2b144186de
-- supabase/owner_month_cash_integrity_candidate.sql 5250739e6311a78ef83e1f374ed7497a75da1262
-- supabase/owner_staff_payment_correction_candidate.sql 33aa31930474e21b40096305e046ed326be2a835
-- supabase/owner_hr_integrity_candidate.sql 56806e8bc3b99b2208dafdc27754c99006f768a3
-- supabase/owner_shared_expense_projection_candidate.sql 7a46f40b03293157436e050fe34c0bbd4ffd4207
BEGIN;
SET LOCAL search_path=pg_catalog,public,extensions;
DO $pre$
DECLARE t text;n bigint;
BEGIN
 FOREACH t IN ARRAY ARRAY['public.restaurant_purchases','public.restaurant_expenses','public.restaurant_supplier_payments','public.restaurant_employees','public.restaurant_employee_payments','public.restaurant_cashbook_closings','public.bite_property_shift_closings','public.restaurant_customer_ledger_entries','public.restaurant_cashbook_manual_entries','public.bite_properties','public.bite_property_outlets','public.bite_refund_jobs','public.platform_admins','bite_partner_stage_private.website_secondary_identity','storage.objects']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Expected empty staged financial or property relation: %',t; END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['public.restaurant_inventory_items','public.restaurant_purchase_items','public.restaurant_stock_movements','public.restaurant_employee_attendance','public.restaurant_employee_leaves','public.restaurant_employee_salary_closings','private.owner_operation_requests','private.owner_expense_bills','private.owner_expense_allocations','private.owner_purchase_receipts','private.owner_purchase_receipt_lines','private.owner_stock_reviews','private.owner_recipes','private.owner_recipe_uses','private.owner_recipe_use_movements','private.owner_attendance_history','private.owner_payroll_drafts','private.owner_payroll_draft_lines','private.owner_settlement_reviews','private.owner_report_presets','private.owner_cash_closings','private.owner_cash_reopen_events','private.owner_payroll_recall_events','private.owner_expense_attachments','private.owner_recipe_write_authorizations','private.owner_legacy_cash_reopens','private.owner_legacy_cash_reopen_sources','private.owner_history_reference_corrections','private.owner_expense_payment_corrections','private.owner_staff_payment_corrections','public.restaurant_customer_ledger','public.restaurant_customer_balances']::text[] LOOP
  IF to_regclass(t) IS NOT NULL THEN RAISE EXCEPTION 'New staged dependency already exists: %',t; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname=ANY(ARRAY['public.normalize_indian_phone','public.record_restaurant_supplier_payment','public.record_restaurant_khata_receipt','public.guard_restaurant_order_payment','public.guard_restaurant_order_refund','public.replace_unpaid_pos_order','public.void_unpaid_pos_order','public.close_restaurant_cashbook_day','public.guard_inventory_item_identity','public.set_inventory_item_updated_at','public.guard_purchase_item_inventory_link','public.guard_restaurant_stock_movement','public.create_pos_order_with_balance_action','private.owner_ops_business_day','public.record_purchase_item_stock_movement','public.owner_close_employee_salary_month','public.guard_closed_employee_salary_payment','public.guard_purchase_with_stock_postings','private.owner_ops_purchase_line_guard','private.owner_ops_allocated_expense_guard','private.owner_ops_access','private.owner_ops_assert_open_day','private.owner_ops_cash_guard','private.owner_ops_receipt_allowed','private.owner_ops_amount','private.owner_ops_method','private.owner_ops_stock_quantity','private.owner_ops_recipe_write_allowed','private.owner_apply_recipe_use','private.owner_consume_recipe_order','private.owner_ops_ledger','private.owner_ops_expense_pay','public.owner_operations_command','public.owner_operations_workspace','public.owner_operations_request_status','private.owner_legacy_cash_unreleased','private.owner_legacy_cash_lock_active','private.owner_legacy_cash_sources','private.owner_legacy_cash_can_reopen','private.owner_cash_lock_days','private.owner_cash_source_lock_guard','private.owner_legacy_cash_snapshot_immutable','private.owner_legacy_cash_audit_immutable','private.owner_legacy_cash_reopen','private.owner_cash_closing_version_guard','private.owner_legacy_close_insert_guard','private.owner_cash_lock_legacy_outlet','private.owner_expense_delete_allowed','private.bite_history_reference_insert_guard','private.bite_history_reference_owner','private.bite_historical_reference_correction','public.bite_historical_reference_correction','private.owner_manual_cashbook_scope','private.owner_manual_cashbook_day_open','private.owner_manual_cashbook_rows','private.owner_expense_payment_correction_snapshot','private.owner_expense_payment_correction_rows','private.owner_accounting_review','public.owner_accounting_review','private.owner_month_cash_integrity','public.owner_month_cash_integrity','private.owner_staff_payment_scope','private.owner_staff_payment_period_eligible','private.owner_staff_payment_snapshot','private.bite_guard_approved_attendance','private.bite_guard_approved_leave_payroll','private.owner_paid_payroll_apply_blocker_v1','private.owner_paid_payroll_review_v1','public.owner_paid_payroll_review_v1']::text[]))
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR (SELECT count(*) FROM storage.buckets)<>1
 OR EXISTS(SELECT 1 FROM pg_policies WHERE policyname IN('owner_ops_finance_boundary','owner_ops_receipt_insert','owner_ops_receipt_read'))
 OR strpos(pg_get_functiondef('private.bite_guard_restaurant_staff()'::regprocedure),'owner_ops_recipe_write_allowed')<>0
 THEN RAISE EXCEPTION 'Unexpected existing operations or access state'; END IF;
END $pre$;
CREATE TEMP TABLE bite_ops_preserve_qa ON COMMIT DROP AS
 SELECT (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o) AS orders_digest,
 (SELECT md5(coalesce(string_agg(to_jsonb(f)::text,'|' ORDER BY f.id),'')) FROM public.order_financials f) AS financial_digest,
 (SELECT count(*) FROM auth.users) AS user_count;
CREATE TABLE "public"."restaurant_inventory_items" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "name" text NOT NULL,
  "category" text,
  "unit" text NOT NULL,
  "reorder_level" numeric(14,3) NOT NULL,
  "notes" text,
  "is_active" boolean NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_purchase_items" (
  "id" uuid NOT NULL,
  "purchase_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "item_name" text NOT NULL,
  "quantity" numeric(14,3) NOT NULL,
  "unit" text NOT NULL,
  "unit_cost" numeric(14,2) NOT NULL,
  "line_total" numeric(14,2) GENERATED ALWAYS AS (round((quantity * unit_cost), 2)) STORED,
  "created_at" timestamp with time zone NOT NULL,
  "inventory_item_id" uuid
);
CREATE TABLE "public"."restaurant_stock_movements" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "inventory_item_id" uuid NOT NULL,
  "movement_type" text NOT NULL,
  "quantity" numeric(14,3) NOT NULL,
  "unit_cost" numeric(14,2),
  "movement_date" date NOT NULL,
  "expiry_date" date,
  "reference" text,
  "notes" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "purchase_item_id" uuid
);
CREATE TABLE "public"."restaurant_employee_attendance" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "employee_id" uuid NOT NULL,
  "attendance_date" date NOT NULL,
  "status" text NOT NULL,
  "check_in" time without time zone,
  "check_out" time without time zone,
  "notes" text,
  "recorded_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_employee_leaves" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "employee_id" uuid NOT NULL,
  "leave_type" text NOT NULL,
  "start_date" date NOT NULL,
  "end_date" date NOT NULL,
  "reason" text,
  "status" text NOT NULL,
  "created_by" uuid NOT NULL,
  "approved_by" uuid,
  "approved_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_employee_salary_closings" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "employee_id" uuid NOT NULL,
  "period_month" date NOT NULL,
  "approved_gross" numeric(14,2) NOT NULL,
  "approved_bonus" numeric(14,2) NOT NULL,
  "approved_deduction" numeric(14,2) NOT NULL,
  "advance_applied" numeric(14,2) NOT NULL,
  "salary_bonus_paid_at_close" numeric(14,2) NOT NULL,
  "due_at_close" numeric(14,2) NOT NULL,
  "note" text NOT NULL,
  "request_id" uuid NOT NULL,
  "approved_by" uuid NOT NULL,
  "approved_at" timestamp with time zone NOT NULL
);
ALTER TABLE "public"."restaurant_employee_attendance" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_employee_attendance" ALTER COLUMN "recorded_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_employee_attendance" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_employee_attendance" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_employee_leaves" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_employee_leaves" ALTER COLUMN "status" SET DEFAULT 'Pending'::text;
ALTER TABLE "public"."restaurant_employee_leaves" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_employee_leaves" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_employee_leaves" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_employee_salary_closings" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_employee_salary_closings" ALTER COLUMN "approved_bonus" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_employee_salary_closings" ALTER COLUMN "approved_deduction" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_employee_salary_closings" ALTER COLUMN "advance_applied" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_employee_salary_closings" ALTER COLUMN "salary_bonus_paid_at_close" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_employee_salary_closings" ALTER COLUMN "note" SET DEFAULT ''::text;
ALTER TABLE "public"."restaurant_employee_salary_closings" ALTER COLUMN "approved_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_inventory_items" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_inventory_items" ALTER COLUMN "unit" SET DEFAULT 'pcs'::text;
ALTER TABLE "public"."restaurant_inventory_items" ALTER COLUMN "reorder_level" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_inventory_items" ALTER COLUMN "is_active" SET DEFAULT true;
ALTER TABLE "public"."restaurant_inventory_items" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_inventory_items" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_inventory_items" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_purchase_items" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_purchase_items" ALTER COLUMN "unit" SET DEFAULT 'pcs'::text;
ALTER TABLE "public"."restaurant_purchase_items" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_stock_movements" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_stock_movements" ALTER COLUMN "movement_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_stock_movements" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_stock_movements" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_employee_attendance" ADD CONSTRAINT "restaurant_employee_attendance_check" CHECK (check_in IS NULL OR check_out IS NULL OR check_out >= check_in);
ALTER TABLE "public"."restaurant_employee_attendance" ADD CONSTRAINT "restaurant_employee_attendance_employee_id_attendance_date_key" UNIQUE (employee_id, attendance_date);
ALTER TABLE "public"."restaurant_employee_attendance" ADD CONSTRAINT "restaurant_employee_attendance_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_employee_attendance" ADD CONSTRAINT "restaurant_employee_attendance_status_check" CHECK (status = ANY (ARRAY['Present'::text, 'Absent'::text, 'Half Day'::text, 'Leave'::text, 'Holiday'::text]));
ALTER TABLE "public"."restaurant_employee_leaves" ADD CONSTRAINT "restaurant_employee_leaves_check" CHECK (end_date >= start_date);
ALTER TABLE "public"."restaurant_employee_leaves" ADD CONSTRAINT "restaurant_employee_leaves_leave_type_check" CHECK (leave_type = ANY (ARRAY['Casual'::text, 'Sick'::text, 'Unpaid'::text, 'Other'::text]));
ALTER TABLE "public"."restaurant_employee_leaves" ADD CONSTRAINT "restaurant_employee_leaves_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_employee_leaves" ADD CONSTRAINT "restaurant_employee_leaves_status_check" CHECK (status = ANY (ARRAY['Pending'::text, 'Approved'::text, 'Rejected'::text]));
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_cl_restaurant_id_employee_id_per_key" UNIQUE (restaurant_id, employee_id, period_month);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_clo_salary_bonus_paid_at_close_check" CHECK (salary_bonus_paid_at_close >= 0::numeric);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_advance_applied_check" CHECK (advance_applied >= 0::numeric);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_approved_bonus_check" CHECK (approved_bonus >= 0::numeric);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_approved_deduction_check" CHECK (approved_deduction >= 0::numeric);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_approved_gross_check" CHECK (approved_gross >= 0::numeric);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_due_at_close_check" CHECK (due_at_close >= 0::numeric);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_note_check" CHECK (length(note) <= 500);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_period_month_check" CHECK (period_month = date_trunc('month'::text, period_month::timestamp with time zone)::date);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_request_id_key" UNIQUE (request_id);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "salary_close_entitlement_check" CHECK ((approved_deduction + advance_applied + salary_bonus_paid_at_close) <= (approved_gross + approved_bonus));
ALTER TABLE "public"."restaurant_inventory_items" ADD CONSTRAINT "restaurant_inventory_items_name_check" CHECK (length(btrim(name)) >= 1 AND length(btrim(name)) <= 160);
ALTER TABLE "public"."restaurant_inventory_items" ADD CONSTRAINT "restaurant_inventory_items_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_inventory_items" ADD CONSTRAINT "restaurant_inventory_items_reorder_level_check" CHECK (reorder_level >= 0::numeric);
ALTER TABLE "public"."restaurant_inventory_items" ADD CONSTRAINT "restaurant_inventory_items_unit_check" CHECK (length(btrim(unit)) >= 1 AND length(btrim(unit)) <= 24);
ALTER TABLE "public"."restaurant_purchase_items" ADD CONSTRAINT "restaurant_purchase_items_item_name_check" CHECK (length(btrim(item_name)) >= 1 AND length(btrim(item_name)) <= 160);
ALTER TABLE "public"."restaurant_purchase_items" ADD CONSTRAINT "restaurant_purchase_items_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_purchase_items" ADD CONSTRAINT "restaurant_purchase_items_quantity_check" CHECK (quantity > 0::numeric);
ALTER TABLE "public"."restaurant_purchase_items" ADD CONSTRAINT "restaurant_purchase_items_unit_check" CHECK (length(btrim(unit)) >= 1 AND length(btrim(unit)) <= 24);
ALTER TABLE "public"."restaurant_purchase_items" ADD CONSTRAINT "restaurant_purchase_items_unit_cost_check" CHECK (unit_cost >= 0::numeric);
ALTER TABLE "public"."restaurant_stock_movements" ADD CONSTRAINT "restaurant_stock_movements_movement_type_check" CHECK (movement_type = ANY (ARRAY['opening'::text, 'purchase'::text, 'adjustment_in'::text, 'adjustment_out'::text, 'wastage'::text]));
ALTER TABLE "public"."restaurant_stock_movements" ADD CONSTRAINT "restaurant_stock_movements_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_stock_movements" ADD CONSTRAINT "restaurant_stock_movements_quantity_check" CHECK (quantity > 0::numeric);
ALTER TABLE "public"."restaurant_stock_movements" ADD CONSTRAINT "restaurant_stock_movements_unit_cost_check" CHECK (unit_cost IS NULL OR unit_cost >= 0::numeric);
CREATE INDEX restaurant_employee_attendance_employee_date_idx ON public.restaurant_employee_attendance USING btree (employee_id, attendance_date DESC);
CREATE INDEX restaurant_employee_attendance_recorded_by_idx ON public.restaurant_employee_attendance USING btree (recorded_by);
CREATE INDEX restaurant_employee_attendance_rest_date_idx ON public.restaurant_employee_attendance USING btree (restaurant_id, attendance_date DESC);
CREATE INDEX restaurant_employee_leaves_approved_by_idx ON public.restaurant_employee_leaves USING btree (approved_by);
CREATE INDEX restaurant_employee_leaves_created_by_idx ON public.restaurant_employee_leaves USING btree (created_by);
CREATE INDEX restaurant_employee_leaves_employee_idx ON public.restaurant_employee_leaves USING btree (employee_id);
CREATE INDEX restaurant_employee_leaves_rest_date_idx ON public.restaurant_employee_leaves USING btree (restaurant_id, start_date DESC);
CREATE INDEX salary_closings_employee_month ON public.restaurant_employee_salary_closings USING btree (restaurant_id, employee_id, period_month DESC);
CREATE INDEX restaurant_inventory_items_created_by_idx ON public.restaurant_inventory_items USING btree (created_by);
CREATE UNIQUE INDEX restaurant_inventory_items_name_unique ON public.restaurant_inventory_items USING btree (restaurant_id, lower(name));
CREATE INDEX restaurant_inventory_items_restaurant_idx ON public.restaurant_inventory_items USING btree (restaurant_id, is_active, name);
CREATE INDEX restaurant_purchase_items_inventory_item_idx ON public.restaurant_purchase_items USING btree (inventory_item_id);
CREATE INDEX restaurant_purchase_items_purchase_idx ON public.restaurant_purchase_items USING btree (purchase_id);
CREATE INDEX restaurant_purchase_items_restaurant_idx ON public.restaurant_purchase_items USING btree (restaurant_id);
CREATE INDEX restaurant_stock_movements_created_by_idx ON public.restaurant_stock_movements USING btree (created_by);
CREATE INDEX restaurant_stock_movements_item_date_idx ON public.restaurant_stock_movements USING btree (inventory_item_id, movement_date DESC);
CREATE UNIQUE INDEX restaurant_stock_movements_purchase_item_unique ON public.restaurant_stock_movements USING btree (purchase_item_id) WHERE (purchase_item_id IS NOT NULL);
CREATE INDEX restaurant_stock_movements_restaurant_date_idx ON public.restaurant_stock_movements USING btree (restaurant_id, movement_date DESC);
ALTER TABLE "public"."restaurant_employee_attendance" ADD CONSTRAINT "restaurant_employee_attendance_employee_id_fkey" FOREIGN KEY (employee_id) REFERENCES restaurant_employees(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_employee_attendance" ADD CONSTRAINT "restaurant_employee_attendance_recorded_by_fkey" FOREIGN KEY (recorded_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_employee_attendance" ADD CONSTRAINT "restaurant_employee_attendance_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_employee_leaves" ADD CONSTRAINT "restaurant_employee_leaves_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_employee_leaves" ADD CONSTRAINT "restaurant_employee_leaves_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_employee_leaves" ADD CONSTRAINT "restaurant_employee_leaves_employee_id_fkey" FOREIGN KEY (employee_id) REFERENCES restaurant_employees(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_employee_leaves" ADD CONSTRAINT "restaurant_employee_leaves_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_employee_id_fkey" FOREIGN KEY (employee_id) REFERENCES restaurant_employees(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_employee_salary_closings" ADD CONSTRAINT "restaurant_employee_salary_closings_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_inventory_items" ADD CONSTRAINT "restaurant_inventory_items_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_inventory_items" ADD CONSTRAINT "restaurant_inventory_items_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_purchase_items" ADD CONSTRAINT "restaurant_purchase_items_inventory_item_id_fkey" FOREIGN KEY (inventory_item_id) REFERENCES restaurant_inventory_items(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_purchase_items" ADD CONSTRAINT "restaurant_purchase_items_purchase_id_fkey" FOREIGN KEY (purchase_id) REFERENCES restaurant_purchases(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_purchase_items" ADD CONSTRAINT "restaurant_purchase_items_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_stock_movements" ADD CONSTRAINT "restaurant_stock_movements_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_stock_movements" ADD CONSTRAINT "restaurant_stock_movements_inventory_item_id_fkey" FOREIGN KEY (inventory_item_id) REFERENCES restaurant_inventory_items(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_stock_movements" ADD CONSTRAINT "restaurant_stock_movements_purchase_item_id_fkey" FOREIGN KEY (purchase_item_id) REFERENCES restaurant_purchase_items(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_stock_movements" ADD CONSTRAINT "restaurant_stock_movements_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_employee_attendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_employee_leaves" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_employee_salary_closings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_inventory_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_purchase_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_stock_movements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Inventory managers insert" ON "public"."restaurant_inventory_items" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) AND (created_by = ( SELECT auth.uid() AS uid))));
CREATE POLICY "Inventory managers update" ON "public"."restaurant_inventory_items" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false)) WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false));
CREATE POLICY "Inventory members read" ON "public"."restaurant_inventory_items" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Inventory owners delete" ON "public"."restaurant_inventory_items" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_inventory_items" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'inventory'::text));
CREATE POLICY "Purchase items managers insert" ON "public"."restaurant_purchase_items" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false) AND (EXISTS ( SELECT 1
   FROM restaurant_purchases p
  WHERE ((p.id = restaurant_purchase_items.purchase_id) AND (p.restaurant_id = restaurant_purchase_items.restaurant_id))))));
CREATE POLICY "Purchase items members read" ON "public"."restaurant_purchase_items" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Purchase items owners delete" ON "public"."restaurant_purchase_items" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false));
CREATE POLICY "Purchase items owners update" ON "public"."restaurant_purchase_items" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false)) WITH CHECK (((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false) AND (EXISTS ( SELECT 1
   FROM restaurant_purchases p
  WHERE ((p.id = restaurant_purchase_items.purchase_id) AND (p.restaurant_id = restaurant_purchase_items.restaurant_id))))));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_purchase_items" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'inventory'::text));
CREATE POLICY "Stock movements managers insert" ON "public"."restaurant_stock_movements" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) AND (created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM restaurant_inventory_items i
  WHERE ((i.id = restaurant_stock_movements.inventory_item_id) AND (i.restaurant_id = restaurant_stock_movements.restaurant_id))))));
CREATE POLICY "Stock movements members read" ON "public"."restaurant_stock_movements" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_stock_movements" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'inventory'::text));
CREATE POLICY "Attendance managers insert" ON "public"."restaurant_employee_attendance" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) AND (recorded_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM restaurant_employees e
  WHERE ((e.id = restaurant_employee_attendance.employee_id) AND (e.restaurant_id = restaurant_employee_attendance.restaurant_id))))));
CREATE POLICY "Attendance managers update" ON "public"."restaurant_employee_attendance" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false)) WITH CHECK (((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false) AND (EXISTS ( SELECT 1
   FROM restaurant_employees e
  WHERE ((e.id = restaurant_employee_attendance.employee_id) AND (e.restaurant_id = restaurant_employee_attendance.restaurant_id))))));
CREATE POLICY "Attendance members read" ON "public"."restaurant_employee_attendance" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Attendance owners delete" ON "public"."restaurant_employee_attendance" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_employee_attendance" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'staff_management'::text));
CREATE POLICY "Leaves managers insert" ON "public"."restaurant_employee_leaves" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) AND (created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM restaurant_employees e
  WHERE ((e.id = restaurant_employee_leaves.employee_id) AND (e.restaurant_id = restaurant_employee_leaves.restaurant_id))))));
CREATE POLICY "Leaves managers update" ON "public"."restaurant_employee_leaves" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false)) WITH CHECK (((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false) AND (EXISTS ( SELECT 1
   FROM restaurant_employees e
  WHERE ((e.id = restaurant_employee_leaves.employee_id) AND (e.restaurant_id = restaurant_employee_leaves.restaurant_id))))));
CREATE POLICY "Leaves members read" ON "public"."restaurant_employee_leaves" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Leaves owners delete" ON "public"."restaurant_employee_leaves" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_employee_leaves" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'staff_management'::text));
CREATE POLICY "salary_closings_owner_read" ON "public"."restaurant_employee_salary_closings" AS PERMISSIVE FOR SELECT TO "authenticated" USING (has_restaurant_role(restaurant_id, ARRAY['owner'::text]));
CREATE VIEW "public"."restaurant_customer_ledger" WITH (security_invoker=true) AS
 SELECT l.id AS entry_id,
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
  WHERE r.refund_amount > 0::numeric;
CREATE VIEW "public"."restaurant_customer_balances" WITH (security_invoker=true) AS
 SELECT c.id AS customer_id,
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
  GROUP BY c.id, c.restaurant_id, c.full_name, c.phone, c.status;
CREATE OR REPLACE FUNCTION public.normalize_indian_phone(p_phone text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case
  when length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'))=12
   and left(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),2)='91'
   then right(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),10)
  when length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'))=11
   and left(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),1)='0'
   then right(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),10)
  else nullif(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),'')
 end;
$function$;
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
end $function$;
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
end $function$;
CREATE OR REPLACE FUNCTION public.guard_restaurant_order_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 order_total numeric(14,2); order_channel text; order_status text;
 paid_total numeric(14,2); refund_total numeric(14,2); cancelled_total numeric(14,2);
begin
 if not public.has_restaurant_role(new.restaurant_id,array['owner','manager','staff']) then
  raise exception 'Restaurant team access required to record payment';
 end if;
 perform 1 from public.orders o where o.id=new.order_id and o.restaurant_id=new.restaurant_id for update;
 if not found then raise exception 'Order must belong to the same restaurant'; end if;
 select o.amount,o.channel,o.status into order_total,order_channel,order_status
 from public.orders o where o.id=new.order_id;
 if order_status in ('Rejected','Cancelled') then raise exception 'Cannot record a payment for a rejected or cancelled order'; end if;
 if order_channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Manual payment entry is only for POS orders; online platform payments are provider managed';
 end if;
 select coalesce(sum(p.amount),0) into paid_total from public.restaurant_order_payments p where p.order_id=new.order_id;
 select coalesce(sum(r.refund_amount),0),coalesce(sum(r.cancelled_sale_amount),0)
 into refund_total,cancelled_total from public.restaurant_order_refunds r
 where r.order_id=new.order_id and r.restaurant_id=new.restaurant_id;
 if paid_total-refund_total+new.amount>order_total-cancelled_total then
  raise exception 'Payment exceeds the remaining order balance';
 end if;
 if exists(select 1 from public.restaurant_cashbook_closings c
  where c.restaurant_id=new.restaurant_id and c.close_date=new.payment_date) then
  raise exception 'This cashbook day is already closed';
 end if;
 return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.guard_restaurant_order_refund()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 v_order_total numeric(14,2); v_channel text; v_status text;
 v_paid_total numeric(14,2); v_prior_refund numeric(14,2); v_prior_cancelled numeric(14,2);
begin
 if auth.uid() is null or not public.has_restaurant_role(new.restaurant_id,array['owner']) then
  raise exception 'Only restaurant Owner can record refunds';
 end if;
 perform 1 from public.orders o where o.id=new.order_id and o.restaurant_id=new.restaurant_id for update;
 if not found then raise exception 'Order must belong to the same restaurant'; end if;
 select o.amount,o.channel,o.status into v_order_total,v_channel,v_status
 from public.orders o where o.id=new.order_id and o.restaurant_id=new.restaurant_id;
 if v_channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Refund recording is currently enabled only for POS orders';
 end if;
 if v_status not in ('Completed','Rejected','Cancelled') then
  raise exception 'Complete or cancel the order before recording a refund';
 end if;
 if new.created_by is distinct from auth.uid() then raise exception 'Refund creator must be the signed-in Owner'; end if;
 if new.refund_date is null then raise exception 'Refund date is required'; end if;
 if new.reason is null or length(btrim(new.reason))<2 then raise exception 'Refund reason is required'; end if;
 select coalesce(sum(p.amount),0) into v_paid_total
 from public.restaurant_order_payments p where p.order_id=new.order_id and p.restaurant_id=new.restaurant_id;
 select coalesce(sum(r.refund_amount),0),coalesce(sum(r.cancelled_sale_amount),0)
 into v_prior_refund,v_prior_cancelled
 from public.restaurant_order_refunds r where r.order_id=new.order_id and r.restaurant_id=new.restaurant_id;
 if new.refund_amount+v_prior_refund>v_paid_total then
  raise exception 'Refund cannot exceed the amount actually collected and not yet refunded';
 end if;
 if v_status='Completed' and new.refund_amount+v_prior_refund>new.cancelled_sale_amount+v_prior_cancelled then
  raise exception 'Returned money cannot exceed the sale amount cancelled';
 end if;
 if v_status in ('Rejected','Cancelled') and new.cancelled_sale_amount<>0 then
  raise exception 'Rejected or cancelled orders already have their sale reversed; enter only the actual refund amount';
 end if;
 if v_status='Completed' and new.cancelled_sale_amount+v_prior_cancelled>v_order_total then
  raise exception 'Cancelled sale amount cannot exceed the order total';
 end if;
 if exists(select 1 from public.restaurant_cashbook_closings c
   where c.restaurant_id=new.restaurant_id and c.close_date=new.refund_date) then
  raise exception 'This cashbook day is already closed';
 end if;
 return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.replace_unpaid_pos_order(p_original_order_id uuid, p_restaurant_id uuid, p_order_code text, p_customer_name text, p_customer_phone text, p_items jsonb, p_paid_amount numeric, p_payment_method text, p_payment_date date, p_reference text, p_balance_action text, p_writeoff_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_order public.orders%rowtype;
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 select * into v_order from public.orders
 where id=p_original_order_id and restaurant_id=p_restaurant_id for update;
 if not found or v_order.channel<>'POS - Counter' or v_order.is_demo
    or v_order.status<>'Received' or v_order.waived_off_amount<>0 then
  raise exception 'Only unpaid, open POS counter bills can be corrected';
 end if;
 if exists(select 1 from public.restaurant_order_payments where order_id=p_original_order_id)
    or exists(select 1 from public.restaurant_order_refunds where order_id=p_original_order_id)
    or exists(select 1 from public.restaurant_cashbook_closings where restaurant_id=p_restaurant_id and close_date=timezone('Asia/Kolkata',v_order.order_date)::date) then
  raise exception 'Paid, refunded or closed-day bills cannot be edited; use the refund/correction workflow';
 end if;
 update public.orders set status='Cancelled',status_note='Replaced by corrected POS bill'
 where id=p_original_order_id and restaurant_id=p_restaurant_id;
 return public.create_pos_order_with_balance_action(
   p_restaurant_id,p_order_code,p_customer_name,p_customer_phone,p_items,
   p_paid_amount,p_payment_method,p_payment_date,p_reference,p_balance_action,p_writeoff_reason
 );
end; $function$;
CREATE OR REPLACE FUNCTION public.void_unpaid_pos_order(p_order_id uuid, p_reason text DEFAULT 'Voided by restaurant owner'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_order public.orders%rowtype;
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found or v_order.channel <> 'POS - Counter' or v_order.is_demo
    or v_order.status<>'Received' or v_order.waived_off_amount<>0 then
   raise exception 'Only unpaid, open POS counter bills can be voided';
 end if;
 if not public.has_restaurant_role(v_order.restaurant_id,array['owner']) then
   raise exception 'Owner access required' using errcode='42501';
 end if;
 if exists(select 1 from public.restaurant_order_payments where order_id=p_order_id)
    or exists(select 1 from public.restaurant_order_refunds where order_id=p_order_id)
    or exists(select 1 from public.restaurant_cashbook_closings where restaurant_id=v_order.restaurant_id and close_date=timezone('Asia/Kolkata',v_order.order_date)::date) then
   raise exception 'Paid, refunded or closed-day bills cannot be voided';
 end if;
 update public.orders set status='Cancelled',
    status_note=left(coalesce(nullif(btrim(p_reason),''),'Voided by owner'),250)
 where id=p_order_id and restaurant_id=v_order.restaurant_id;
 return p_order_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.close_restaurant_cashbook_day(p_restaurant_id uuid, p_close_date date, p_opening_cash numeric, p_counted_cash numeric, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_in numeric(14,2); v_out numeric(14,2); v_expected numeric(14,2); v_id uuid;
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then raise exception 'Only Owner can close the cashbook day'; end if;
 if p_opening_cash<0 or p_counted_cash<0 then raise exception 'Cash amounts cannot be negative'; end if;
 select coalesce(sum(case when direction='in' then amount else 0 end),0),
        coalesce(sum(case when direction='out' then amount else 0 end),0)
 into v_in,v_out
 from public.restaurant_cashbook_entries
 where restaurant_id=p_restaurant_id and entry_date=p_close_date and payment_method='Cash';
 v_expected:=p_opening_cash+v_in-v_out;
 insert into public.restaurant_cashbook_closings(
  restaurant_id,close_date,opening_cash,cash_in,cash_out,expected_cash,counted_cash,difference,notes,closed_by
 ) values(
  p_restaurant_id,p_close_date,p_opening_cash,v_in,v_out,v_expected,p_counted_cash,
  p_counted_cash-v_expected,nullif(p_notes,''),auth.uid()
 ) returning id into v_id;
 return v_id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.guard_inventory_item_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' and (new.restaurant_id is distinct from old.restaurant_id or new.created_by is distinct from old.created_by) then
  raise exception 'Inventory item ownership fields are immutable';
 end if;
 return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.set_inventory_item_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin new.updated_at:=now(); return new; end; $function$;
CREATE OR REPLACE FUNCTION public.guard_purchase_item_inventory_link()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare purchase_restaurant uuid; item_restaurant uuid; item_unit text;
begin
 select p.restaurant_id into purchase_restaurant from public.restaurant_purchases p where p.id=new.purchase_id;
 if purchase_restaurant is null or purchase_restaurant<>new.restaurant_id then raise exception 'Purchase item and purchase must belong to the same restaurant'; end if;
 if new.inventory_item_id is not null then
  select i.restaurant_id,i.unit into item_restaurant,item_unit from public.restaurant_inventory_items i where i.id=new.inventory_item_id and i.is_active;
  if item_restaurant is null or item_restaurant<>new.restaurant_id then raise exception 'Mapped inventory item must belong to the same restaurant and be active'; end if;
  if lower(btrim(item_unit))<>lower(btrim(new.unit)) then raise exception 'Purchase unit must match inventory item unit'; end if;
 end if;
 if tg_op='UPDATE' and exists(select 1 from public.restaurant_stock_movements m where m.purchase_item_id=old.id) then
  if new.purchase_id is distinct from old.purchase_id
   or new.restaurant_id is distinct from old.restaurant_id
   or new.inventory_item_id is distinct from old.inventory_item_id
   or new.quantity is distinct from old.quantity
   or new.unit is distinct from old.unit
   or new.unit_cost is distinct from old.unit_cost
   or new.item_name is distinct from old.item_name then
   raise exception 'A purchase item already posted to stock cannot be changed';
  end if;
 end if;
 return new;
end;
$function$;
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
$function$;
CREATE OR REPLACE FUNCTION public.create_pos_order_with_balance_action(p_restaurant_id uuid, p_order_code text, p_customer_name text, p_customer_phone text, p_items jsonb, p_paid_amount numeric, p_payment_method text, p_payment_date date, p_reference text, p_balance_action text, p_writeoff_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 v_order_id uuid;
 v_total numeric(14,2);
 v_customer_id uuid;
 v_due numeric(14,2);
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) then
  raise exception 'Owner, Manager or Staff access required';
 end if;
 if p_balance_action not in ('none','udhar','waive_off') then
  raise exception 'Select Udhar or Waive-off for the remaining amount';
 end if;
 if p_balance_action='udhar' then
  if nullif(trim(p_customer_name),'') is null or nullif(trim(p_customer_phone),'') is null then
   raise exception 'Udhar ke liye customer ka naam aur mobile number zaroori hai';
  end if;
  select c.id into v_customer_id
  from public.restaurant_customers c
  where c.restaurant_id=p_restaurant_id
    and c.phone_normalized=public.normalize_indian_phone(p_customer_phone)
    and c.status='Active'
  limit 1;
  if v_customer_id is null then
   insert into public.restaurant_customers(restaurant_id,full_name,phone,created_by)
   values(p_restaurant_id,trim(p_customer_name),trim(p_customer_phone),auth.uid())
   returning id into v_customer_id;
  end if;
 end if;
 v_order_id := public.create_pos_order_with_payment(
  p_restaurant_id,p_order_code,'POS - Counter',p_customer_name,p_customer_phone,
  p_items,coalesce(p_paid_amount,0),p_payment_method,coalesce(p_payment_date,current_date),
  p_reference,null
 );
 select o.amount,o.restaurant_customer_id into v_total,v_customer_id
 from public.orders o where o.id=v_order_id and o.restaurant_id=p_restaurant_id;
 v_due := round(v_total-coalesce(p_paid_amount,0),2);
 if v_due > 0 and p_balance_action='udhar' then
  if v_customer_id is null then
   raise exception 'Customer Khata link nahi ho paya; sale save nahi hui';
  end if;
  -- POS sale debit is already generated by restaurant_customer_ledger view.
  -- Do not insert a second manual debit here.
 elsif v_due > 0 and p_balance_action='waive_off' then
  update public.orders
  set waived_off_amount=v_due
  where id=v_order_id and restaurant_id=p_restaurant_id;
 elsif v_due > 0 then
  raise exception 'Remaining amount ke liye Udhar ya Waive-off chunein';
 end if;
 return v_order_id;
end;
$function$;
-- Owner Professional operations. Additive canonical-source workflows.
-- Existing purchase stock, payments, payroll approvals and closing history are preserved.

create or replace function private.owner_ops_business_day(p_at timestamptz)
returns date language sql immutable set search_path='' as $$
 select ((p_at at time zone 'Asia/Kolkata')-interval '11 hours')::date
$$;
revoke all on function private.owner_ops_business_day(timestamptz) from public,anon,authenticated;

create table if not exists private.owner_operation_requests(
 request_id uuid primary key, property_id uuid not null references public.bite_properties(id),
 restaurant_id uuid references public.restaurants(id), actor_id uuid not null references auth.users(id),
 action text not null, payload jsonb not null, result jsonb not null default '{}', created_at timestamptz not null default now()
);
create index if not exists owner_operation_requests_scope_idx on private.owner_operation_requests(property_id,created_at desc);
create table if not exists private.owner_expense_bills(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.bite_properties(id),
 restaurant_id uuid references public.restaurants(id),supplier_id uuid references public.restaurant_suppliers(id),
 title text not null check(length(btrim(title)) between 2 and 160),category text not null,workspace text not null check(workspace in('hotel','restaurant','shared')),
 bill_date date not null,amount numeric(14,2) not null check(amount>0),note text not null default '',
 receipt_path text,receipt_name text,receipt_type text,created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index if not exists owner_expense_bills_property_idx on private.owner_expense_bills(property_id,bill_date desc);
create table if not exists private.owner_expense_allocations(
 id uuid primary key default gen_random_uuid(),bill_id uuid not null references private.owner_expense_bills(id),
 amount numeric(14,2) not null check(amount>0),payment_date date not null,method text not null,
 reference text not null,restaurant_expense_id uuid unique references public.restaurant_expenses(id),
 property_expense_id uuid unique references public.bite_property_expenses(id),created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 check(num_nonnulls(restaurant_expense_id,property_expense_id)=1)
);
create index if not exists owner_expense_allocations_bill_idx on private.owner_expense_allocations(bill_id);
alter table public.restaurant_suppliers add column if not exists owner_category text not null default '';
alter table public.restaurant_inventory_items add column if not exists owner_unit_cost numeric(14,2) not null default 0 check(owner_unit_cost>=0);
alter table public.restaurant_purchases add column if not exists owner_receiving_mode text not null default 'legacy' check(owner_receiving_mode in('legacy','deferred'));
alter table public.restaurant_purchases add column if not exists owner_cancelled_at timestamptz;
alter table public.restaurant_purchases add column if not exists owner_cancel_reason text;
create table if not exists private.owner_purchase_receipts(
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),
 purchase_id uuid not null references public.restaurant_purchases(id),receipt_date date not null,note text not null,
 request_id uuid not null unique,created_by uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists owner_purchase_receipts_purchase_idx on private.owner_purchase_receipts(purchase_id);
create table if not exists private.owner_purchase_receipt_lines(
 id uuid primary key default gen_random_uuid(),receipt_id uuid not null references private.owner_purchase_receipts(id),
 purchase_item_id uuid not null references public.restaurant_purchase_items(id),inventory_item_id uuid not null references public.restaurant_inventory_items(id),quantity numeric(14,3) not null check(quantity>0)
);
create index if not exists owner_purchase_receipt_lines_item_idx on private.owner_purchase_receipt_lines(purchase_item_id);
create index if not exists owner_purchase_receipt_lines_receipt_idx on private.owner_purchase_receipt_lines(receipt_id);
alter table public.restaurant_stock_movements add column if not exists owner_receipt_line_id uuid unique references private.owner_purchase_receipt_lines(id);

-- Deferred orders do not trigger the legacy full-quantity receipt. Legacy rows keep
-- exactly the prior insert behavior and the existing purchase_item unique key.
create or replace function public.record_purchase_item_stock_movement()
returns trigger language plpgsql set search_path='' as $$
declare p_date date;p_invoice text;p_supplier text;p_creator uuid;p_mode text;
begin
 if new.inventory_item_id is null then return new;end if;
 select p.purchase_date,p.invoice_number,p.created_by,coalesce(s.name,p.supplier_name_snapshot,'Supplier not specified'),p.owner_receiving_mode
 into p_date,p_invoice,p_creator,p_supplier,p_mode from public.restaurant_purchases p left join public.restaurant_suppliers s on s.id=p.supplier_id
 where p.id=new.purchase_id and p.restaurant_id=new.restaurant_id;
 if p_date is null then raise exception 'Purchase header not found for stock posting';end if;
 if p_mode='deferred' then return new;end if;
 insert into public.restaurant_stock_movements(restaurant_id,inventory_item_id,purchase_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by)
 values(new.restaurant_id,new.inventory_item_id,new.id,'purchase',new.quantity,new.unit_cost,p_date,coalesce(nullif(p_invoice,''),'Purchase '||left(new.purchase_id::text,8)),
 'Supplier: '||p_supplier||'; Item: '||new.item_name,coalesce(auth.uid(),p_creator));return new;
end$$;

create table if not exists private.owner_stock_reviews(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.bite_properties(id),restaurant_id uuid not null references public.restaurants(id),
 item_id uuid not null references public.restaurant_inventory_items(id),kind text not null check(kind in('count','waste')),day date not null,
 before_quantity numeric(14,3) not null,after_quantity numeric(14,3) not null check(after_quantity>=0),unit_cost numeric(14,2) not null,
 reason text not null,note text not null,movement_id uuid unique references public.restaurant_stock_movements(id),created_by uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists owner_stock_reviews_scope_idx on private.owner_stock_reviews(restaurant_id,day desc);
create table if not exists private.owner_recipes(
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),menu_item_id uuid not null references public.menu_items(id),
 name text not null,servings numeric(14,3) not null check(servings>0),ingredients jsonb not null check(jsonb_typeof(ingredients)='array'),
 note text not null default '',version integer not null default 1,created_by uuid not null references auth.users(id),updated_at timestamptz not null default now(),unique(restaurant_id,menu_item_id)
);
create table if not exists private.owner_recipe_uses(
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),property_id uuid not null references public.bite_properties(id),
 source_id text not null,order_id uuid references public.orders(id),day date not null,needs jsonb not null,recipe_snapshot jsonb not null default '[]',
 status text not null check(status in('applied','blocked','skipped')),note text not null default '',created_by uuid references auth.users(id),created_at timestamptz not null default now(),applied_at timestamptz,
 unique(restaurant_id,source_id)
);
create index if not exists owner_recipe_uses_scope_idx on private.owner_recipe_uses(restaurant_id,day desc);
-- Recipe movement uses the existing validated outward type, retaining source linkage
-- in a separate immutable allocation. No movement enum or old valuation is redefined.
create table if not exists private.owner_recipe_use_movements(
 use_id uuid not null references private.owner_recipe_uses(id),item_id uuid not null references public.restaurant_inventory_items(id),
 movement_id uuid not null unique references public.restaurant_stock_movements(id),primary key(use_id,item_id)
);
create table if not exists private.owner_attendance_history(
 id uuid primary key default gen_random_uuid(),attendance_id uuid not null references public.restaurant_employee_attendance(id),
 restaurant_id uuid not null references public.restaurants(id),before_value jsonb,after_value jsonb not null,reason text not null,actor_id uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists owner_attendance_history_attendance_idx on private.owner_attendance_history(attendance_id);
alter table public.restaurant_employee_leaves add column if not exists owner_cancelled_at timestamptz;
alter table public.restaurant_employee_leaves add column if not exists owner_review_note text not null default '';
create table if not exists private.owner_payroll_drafts(
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),month date not null,
 status text not null default 'draft' check(status in('draft','approved')),created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(restaurant_id,month)
);
create table if not exists private.owner_payroll_draft_lines(
 draft_id uuid not null references private.owner_payroll_drafts(id),employee_id uuid not null references public.restaurant_employees(id),
 earned numeric(14,2) not null,bonus numeric(14,2) not null default 0,deduction numeric(14,2) not null default 0,advance numeric(14,2) not null default 0,
 expected_paid numeric(14,2) not null,expected_available numeric(14,2) not null,note text not null default '',reviewed boolean not null default false,
 closing_id uuid references public.restaurant_employee_salary_closings(id),primary key(draft_id,employee_id),check(least(earned,bonus,deduction,advance,expected_paid,expected_available)>=0)
);
create table if not exists private.owner_settlement_reviews(
 settlement_id uuid primary key references public.restaurant_settlements(id),restaurant_id uuid not null references public.restaurants(id),
 expected_net numeric(14,2) not null,received_amount numeric(14,2) not null,review_date date not null,reference text not null,note text not null,
 matched boolean not null,reviewed_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
create table if not exists private.owner_report_presets(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.bite_properties(id),actor_id uuid not null references auth.users(id),
 name text not null,filters jsonb not null,created_at timestamptz not null default now()
);
create index if not exists owner_report_presets_owner_idx on private.owner_report_presets(property_id,actor_id);
create table if not exists private.owner_cash_closings(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.bite_properties(id),day date not null,
 opening_cash numeric(14,2) not null,counted_cash numeric(14,2) not null,expected_cash numeric(14,2) not null,difference numeric(14,2) not null,
 note text not null,source_hash text not null,snapshot jsonb not null,locked boolean not null default true,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),unique(property_id,day)
);

-- Reopen and recall supersede current authority without deleting original snapshots.
alter table private.owner_cash_closings add column if not exists reopened_at timestamptz;
alter table private.owner_cash_closings add column if not exists reopened_by uuid references auth.users(id);
alter table private.owner_cash_closings add column if not exists reopen_reason text;
alter table private.owner_cash_closings drop constraint if exists owner_cash_closings_property_id_day_key;
create unique index if not exists owner_cash_closing_active_day on private.owner_cash_closings(property_id,day)where locked;
create table if not exists private.owner_cash_reopen_events(
 id uuid primary key default gen_random_uuid(),closing_id uuid not null unique references private.owner_cash_closings(id),property_id uuid not null references public.bite_properties(id),
 reason text not null check(length(btrim(reason))>=8),request_id uuid not null unique,actor_id uuid not null references auth.users(id),created_at timestamptz not null default now()
);
alter table private.owner_cash_reopen_events enable row level security;
revoke all on private.owner_cash_reopen_events from public,anon,authenticated;
alter table public.restaurant_employee_salary_closings add column if not exists owner_recalled_at timestamptz;
alter table public.restaurant_employee_salary_closings add column if not exists owner_recalled_by uuid references auth.users(id);
alter table public.restaurant_employee_salary_closings add column if not exists owner_recall_reason text;
alter table public.restaurant_employee_salary_closings drop constraint if exists restaurant_employee_salary_cl_restaurant_id_employee_id_per_key;
create unique index if not exists owner_salary_active_month on public.restaurant_employee_salary_closings(restaurant_id,employee_id,period_month)where owner_recalled_at is null;
-- Legacy direct reads continue to see only currently effective approvals. Historical
-- recalled approvals remain available through the authenticated operations history.
drop policy if exists owner_salary_active_read on public.restaurant_employee_salary_closings;
create policy owner_salary_active_read on public.restaurant_employee_salary_closings as restrictive for select to authenticated using(owner_recalled_at is null or public.is_platform_admin());
create table if not exists private.owner_payroll_recall_events(
 id uuid primary key default gen_random_uuid(),draft_id uuid not null references private.owner_payroll_drafts(id),closing_id uuid not null unique references public.restaurant_employee_salary_closings(id),
 restaurant_id uuid not null references public.restaurants(id),reason text not null check(length(btrim(reason))>=8),request_id uuid not null,actor_id uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists owner_payroll_recall_draft_idx on private.owner_payroll_recall_events(draft_id,created_at desc);
alter table private.owner_payroll_recall_events enable row level security;
revoke all on private.owner_payroll_recall_events from public,anon,authenticated;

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
    where restaurant_id=p_restaurant_id and employee_id=p_employee_id and period_month=p_period_month and owner_recalled_at is null) then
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
 where restaurant_id=p_restaurant_id and employee_id=p_employee_id and owner_recalled_at is null;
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
      where c.restaurant_id=new.restaurant_id and c.employee_id=new.employee_id and c.owner_recalled_at is null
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
  where c.restaurant_id=new.restaurant_id and c.employee_id=new.employee_id and c.owner_recalled_at is null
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
-- Private tables are RPC-only. RLS denies accidental direct grants later.
do $$declare t text;begin foreach t in array array['owner_operation_requests','owner_expense_bills','owner_expense_allocations','owner_purchase_receipts','owner_purchase_receipt_lines','owner_stock_reviews','owner_recipes','owner_recipe_uses','owner_recipe_use_movements','owner_attendance_history','owner_payroll_drafts','owner_payroll_draft_lines','owner_settlement_reviews','owner_report_presets','owner_cash_closings']loop
 execute format('alter table private.%I enable row level security',t);execute format('revoke all on private.%I from public,anon,authenticated',t);end loop;end$$;

CREATE OR REPLACE FUNCTION public.guard_purchase_with_stock_postings()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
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
 ) or exists(select 1 from private.owner_purchase_receipts r where r.purchase_id=old.id) then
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
create or replace function private.owner_ops_purchase_line_guard()
returns trigger language plpgsql security definer set search_path='' as $$declare pid uuid;rid uuid;begin
 pid:=case when tg_op='DELETE'then old.purchase_id else new.purchase_id end;
 select restaurant_id into rid from public.restaurant_purchases where id=pid;
 if exists(select 1 from public.restaurant_purchases p where p.id=pid and p.owner_receiving_mode='deferred'and(
  exists(select 1 from private.owner_purchase_receipts r where r.purchase_id=p.id)or p.paid_amount>0 or exists(select 1 from public.restaurant_supplier_payments sp where sp.purchase_id=p.id)))then
  raise exception 'Received or paid purchase lines are immutable';
 end if;
 if tg_op='DELETE'then return old;end if;return new;
end$$;
revoke all on function private.owner_ops_purchase_line_guard()from public,anon,authenticated;
drop trigger if exists owner_ops_purchase_lines_immutable on public.restaurant_purchase_items;
create trigger owner_ops_purchase_lines_immutable before insert or update or delete on public.restaurant_purchase_items for each row execute function private.owner_ops_purchase_line_guard();
create or replace function private.owner_ops_allocated_expense_guard()
returns trigger language plpgsql security definer set search_path='' as $$declare oldj jsonb:=to_jsonb(old);newj jsonb:=case when tg_op='UPDATE'then to_jsonb(new)else '{}'::jsonb end;begin
 if exists(select 1 from private.owner_expense_allocations a where a.restaurant_expense_id=old.id or a.property_expense_id=old.id)then
  if tg_op='DELETE'or oldj->'amount'is distinct from newj->'amount'or oldj->'expense_date'is distinct from newj->'expense_date'or oldj->'payment_method'is distinct from newj->'payment_method'or oldj->'method'is distinct from newj->'method'or oldj->'restaurant_id'is distinct from newj->'restaurant_id'or oldj->'property_id'is distinct from newj->'property_id'then raise exception 'Allocated expense payment money/date/source are immutable';end if;
 end if;
 if tg_op='DELETE'then return old;end if;return new;
end$$;
revoke all on function private.owner_ops_allocated_expense_guard()from public,anon,authenticated;
drop trigger if exists owner_ops_expense_payment_immutable on public.restaurant_expenses;
create trigger owner_ops_expense_payment_immutable before update or delete on public.restaurant_expenses for each row execute function private.owner_ops_allocated_expense_guard();
drop trigger if exists owner_ops_expense_payment_immutable on public.bite_property_expenses;
create trigger owner_ops_expense_payment_immutable before update or delete on public.bite_property_expenses for each row execute function private.owner_ops_allocated_expense_guard();

create or replace function private.owner_ops_access(p_property uuid,p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r text;outlet boolean:=false;mgr boolean:=false;own boolean:=false;f boolean;s boolean;i boolean;
begin
 r:=private.bite_property_role(p_property);
 if auth.uid() is null or r is null or public.is_platform_admin() then raise exception 'Active property membership required' using errcode='42501';end if;
 if p_restaurant is not null then
  if not exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant)then raise exception 'Outlet is outside selected property' using errcode='42501';end if;
  outlet:=public.is_restaurant_member(p_restaurant);mgr:=public.has_restaurant_role(p_restaurant,array['owner','manager']);own:=public.has_restaurant_role(p_restaurant,array['owner']);
 end if;
 f:=private.bite_can(p_property,'reporting');i:=mgr and private.bite_can(p_property,'inventory');s:=mgr and private.bite_can(p_property,'staff_management');
 return jsonb_build_object('finance',f,'owner',own and f,'financeWrite',private.bite_staff_can(p_property,'expenses') and (own or p_restaurant is null),
 'expenseEntry',private.bite_staff_can(p_property,'expense_entry') or private.bite_can(p_property,'expenses'),
 'inventory',i,'staff',s,'payroll',own and private.bite_staff_can(p_property,'salary_manage') and private.bite_can(p_property,'staff_management'),
 'customers',outlet and f,'settlements',mgr and f,'closeDay',r in('owner','manager') and f and private.bite_staff_can(p_property,'close_day'));
end$$;
revoke all on function private.owner_ops_access(uuid,uuid) from public,anon,authenticated;

create or replace function private.owner_ops_assert_open_day(p_property uuid,p_day date)
returns void language plpgsql security definer set search_path='' as $$begin
 perform pg_advisory_xact_lock(hashtextextended('owner_ops_cash:'||p_property::text,0));
 if exists(select 1 from private.owner_cash_closings where property_id=p_property and day=p_day and locked)then raise exception 'This business day is locked. Use a documented correction on an open day.' using errcode='23514';end if;
end$$;
revoke all on function private.owner_ops_assert_open_day(uuid,date) from public,anon,authenticated;
create or replace function private.owner_ops_cash_guard()
returns trigger language plpgsql security definer set search_path='' as $$
declare j jsonb;p uuid;d date;rid uuid;v jsonb;begin
 for j in select x from jsonb_array_elements(case when tg_op='UPDATE' then jsonb_build_array(to_jsonb(old),to_jsonb(new)) when tg_op='DELETE' then jsonb_build_array(to_jsonb(old)) else jsonb_build_array(to_jsonb(new)) end)x loop
  if tg_table_name='bite_folio_entries' then
   if j->>'status'<>'confirmed' or j->>'kind' not in('payment','advance','deposit_hold','refund','deposit_return') then continue;end if;
   d:=private.owner_ops_business_day((j->>'created_at')::timestamptz);
  elsif tg_table_name='restaurant_customer_ledger_entries' then
   if j->>'entry_type'<>'credit' then continue;end if;d:=(j->>'entry_date')::date;
  elsif tg_table_name='restaurant_employee_payments' then
   if j->>'payment_type'='Deduction' then continue;end if;d:=(j->>'payment_date')::date;
  elsif tg_table_name='restaurant_purchases' then
   if coalesce((j->>'paid_amount')::numeric,0)<=0 then continue;end if;d:=(j->>'purchase_date')::date;
  else d:=coalesce((j->>'payment_date')::date,(j->>'refund_date')::date,(j->>'expense_date')::date,(j->>'entry_date')::date);end if;
  if d is null then continue;end if;
  p:=(j->>'property_id')::uuid;rid:=(j->>'restaurant_id')::uuid;
  if p is not null then perform private.owner_ops_assert_open_day(p,d);
  else for p in select property_id from public.bite_property_outlets where restaurant_id=rid order by property_id loop perform private.owner_ops_assert_open_day(p,d);end loop;end if;
 end loop;
 if tg_op='DELETE' then return old;end if;return new;
end$$;
revoke all on function private.owner_ops_cash_guard() from public,anon,authenticated;
do $$declare t text;begin foreach t in array array['bite_folio_entries','bite_property_expenses','bite_daily_book_entries','restaurant_expenses','restaurant_purchases','restaurant_order_payments','restaurant_order_refunds','restaurant_supplier_payments','restaurant_employee_payments','restaurant_cashbook_manual_entries','restaurant_customer_ledger_entries']loop
 execute format('drop trigger if exists owner_ops_closed_day on public.%I',t);
 execute format('create trigger owner_ops_closed_day before insert or update or delete on public.%I for each row execute function private.owner_ops_cash_guard()',t);
end loop;end$$;

-- Restrictive policies intersect existing permissive membership policies. Standalone
-- outlet memberships and established platform-admin reads retain their current scope.
do $$declare t text;begin foreach t in array array['order_financials','restaurant_settlements','restaurant_suppliers','restaurant_supplier_payments']loop
 execute format('drop policy if exists owner_ops_finance_boundary on public.%I',t);
 execute format('create policy owner_ops_finance_boundary on public.%I as restrictive for select to authenticated using (public.is_platform_admin() or private.bite_restaurant_staff_can(restaurant_id,%L))',t,case when t='restaurant_suppliers' then 'inventory' else 'reporting' end);
end loop;end$$;
create table if not exists private.owner_expense_attachments(
 expense_id uuid primary key,property_id uuid not null references public.bite_properties(id),bucket text not null default 'bite-owner-receipts',path text not null,name text not null,mime_type text not null,updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
alter table private.owner_expense_attachments enable row level security;
revoke all on private.owner_expense_attachments from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('bite-owner-receipts','bite-owner-receipts',false,2097152,array['image/png','image/jpeg','image/webp','application/pdf']) on conflict(id) do nothing;
create or replace function private.owner_ops_receipt_allowed(p_name text,p_write boolean)
returns boolean language plpgsql stable security definer set search_path='' as $$declare p uuid;begin
 if auth.uid() is null or public.is_platform_admin() then return false;end if;
 begin p:=split_part(p_name,'/',1)::uuid;exception when invalid_text_representation then return false;end;
 if private.bite_property_role(p) is null then return false;end if;
 if p_write then return split_part(p_name,'/',2)=auth.uid()::text and (private.bite_staff_can(p,'expense_entry') or private.bite_can(p,'expenses'));end if;
 return private.bite_can(p,'reporting') or split_part(p_name,'/',2)=auth.uid()::text;
end$$;
revoke all on function private.owner_ops_receipt_allowed(text,boolean) from public,anon;
grant execute on function private.owner_ops_receipt_allowed(text,boolean) to authenticated;
drop policy if exists owner_ops_receipt_insert on storage.objects;
create policy owner_ops_receipt_insert on storage.objects for insert to authenticated with check(bucket_id='bite-owner-receipts' and private.owner_ops_receipt_allowed(name,true));
drop policy if exists owner_ops_receipt_read on storage.objects;
create policy owner_ops_receipt_read on storage.objects for select to authenticated using(bucket_id='bite-owner-receipts' and private.owner_ops_receipt_allowed(name,false));
-- No update/delete policy: attached original receipt objects are immutable.

create or replace function private.owner_ops_amount(p jsonb,k text,zero_ok boolean default false)
returns numeric language plpgsql immutable set search_path='' as $$declare n numeric;begin
 n:=nullif(p->>k,'')::numeric;
 if n is null or n<0 or (not zero_ok and n=0) or n<>round(n,2) or n>99999999.99 then raise exception 'Enter a valid amount for % (at most two decimal places)',k;end if;return n;
end$$;
create or replace function private.owner_ops_method(p text)
returns text language plpgsql immutable set search_path='' as $$begin
 return case p when 'cash' then 'Cash' when 'upi' then 'UPI' when 'bank' then 'Bank Transfer' when 'card' then 'Card' else null end;
end$$;
create or replace function private.owner_ops_stock_quantity(p_item uuid)
returns numeric language sql stable security definer set search_path='' as $$
 select coalesce(sum(case when movement_type in('opening','purchase','adjustment_in')then quantity else -quantity end),0) from public.restaurant_stock_movements where inventory_item_id=p_item
$$;
revoke all on function private.owner_ops_amount(jsonb,text,boolean),private.owner_ops_method(text),private.owner_ops_stock_quantity(uuid) from public,anon,authenticated;

-- The authorization marker is private transaction state, not a user-settable GUC.
create table if not exists private.owner_recipe_write_authorizations(
 movement_id uuid primary key,use_id uuid not null references private.owner_recipe_uses(id),item_id uuid not null,
 quantity numeric(14,3) not null,actor_id uuid,transaction_id bigint not null,backend_pid integer not null
);
alter table private.owner_recipe_write_authorizations enable row level security;
revoke all on private.owner_recipe_write_authorizations from public,anon,authenticated;
alter table public.restaurant_stock_movements add column if not exists owner_recipe_use_id uuid references private.owner_recipe_uses(id);
create unique index if not exists owner_recipe_movement_once on public.restaurant_stock_movements(owner_recipe_use_id,inventory_item_id)where owner_recipe_use_id is not null;
create or replace function private.owner_ops_recipe_write_allowed(j jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare a private.owner_recipe_write_authorizations;u private.owner_recipe_uses;o public.orders;allowed boolean;begin
 select * into a from private.owner_recipe_write_authorizations where movement_id=(j->>'id')::uuid and transaction_id=txid_current()and backend_pid=pg_backend_pid()for update;
 if not found then return false;end if;
 select * into u from private.owner_recipe_uses where id=a.use_id and id=(j->>'owner_recipe_use_id')::uuid for update;
 if not found or u.status<>'blocked'or u.order_id is null or a.actor_id is distinct from auth.uid()or u.created_by is distinct from auth.uid()then return false;end if;
 select * into o from public.orders where id=u.order_id and restaurant_id=u.restaurant_id;
 if not found or o.status in('Cancelled','Rejected')or not exists(select 1 from public.bite_property_outlets where property_id=u.property_id and restaurant_id=u.restaurant_id)then return false;end if;
 allowed:=private.bite_property_role(u.property_id)is not null and(
   (o.created_by=auth.uid()and(o.channel like 'POS - %')and(private.bite_staff_can(u.property_id,'pos_entry')or private.bite_staff_can(u.property_id,'room_charge')))
   or(o.channel~*'own platform|website|^web$'and private.bite_staff_can(u.property_id,'orders_manage')));
 if not allowed or(j->>'restaurant_id')::uuid<>u.restaurant_id or(j->>'inventory_item_id')::uuid<>a.item_id or(j->>'quantity')::numeric<>a.quantity or(u.needs->>a.item_id::text)::numeric<>a.quantity or j->>'movement_type'<>'adjustment_out'or(j->>'created_by')::uuid is distinct from auth.uid()then return false;end if;
 delete from private.owner_recipe_write_authorizations where movement_id=a.movement_id;
 return true;
end$$;
revoke all on function private.owner_ops_recipe_write_allowed(jsonb)from public,anon,authenticated;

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
 if TG_TABLE_NAME='restaurant_stock_movements' and TG_OP='INSERT' and private.owner_ops_recipe_write_allowed(row_data) then return new;end if;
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

create or replace function private.owner_apply_recipe_use(p_use uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u private.owner_recipe_uses;i record;m uuid;shortages jsonb:='[]';begin
 select * into u from private.owner_recipe_uses where id=p_use for update;
 if not found then raise exception 'Recipe usage not found';end if;
 if u.status in('applied','skipped')then return jsonb_build_object('id',u.id,'status',u.status);end if;
 -- Stable lock order across recipes avoids conflicting multi-ingredient deadlocks.
 for i in select key::uuid id,value::numeric quantity from jsonb_each_text(u.needs) order by key loop
  perform 1 from public.restaurant_inventory_items where id=i.id and restaurant_id=u.restaurant_id and is_active for update;
  if not found then raise exception 'Recipe ingredient is outside business or inactive';end if;
  if private.owner_ops_stock_quantity(i.id)<i.quantity then shortages:=shortages||jsonb_build_array(jsonb_build_object('itemId',i.id,'required',i.quantity,'available',private.owner_ops_stock_quantity(i.id)));end if;
 end loop;
 if jsonb_array_length(shortages)>0 then update private.owner_recipe_uses set note='Insufficient stock. Review quantities before retry.' where id=u.id;return jsonb_build_object('id',u.id,'status','blocked','shortages',shortages);end if;
 for i in select key::uuid id,value::numeric quantity from jsonb_each_text(u.needs) order by key loop
  if i.quantity<=0 then raise exception 'Recipe ingredient quantity must be positive';end if;
  m:=gen_random_uuid();
  if u.order_id is not null then insert into private.owner_recipe_write_authorizations(movement_id,use_id,item_id,quantity,actor_id,transaction_id,backend_pid)values(m,u.id,i.id,i.quantity,auth.uid(),txid_current(),pg_backend_pid());end if;
  insert into public.restaurant_stock_movements(id,restaurant_id,inventory_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by,owner_recipe_use_id)
  select m,u.restaurant_id,i.id,'adjustment_out',i.quantity,owner_unit_cost,u.day,'Recipe '||left(u.source_id,100),'Recipe usage '||u.id,coalesce(auth.uid(),u.created_by),u.id from public.restaurant_inventory_items where id=i.id returning id into m;
  delete from private.owner_recipe_write_authorizations where movement_id=m;
  insert into private.owner_recipe_use_movements(use_id,item_id,movement_id)values(u.id,i.id,m);
 end loop;
 update private.owner_recipe_uses set status='applied',applied_at=now(),note='Ingredients consumed once for this source.' where id=u.id;
 return jsonb_build_object('id',u.id,'status','applied');
end$$;
revoke all on function private.owner_apply_recipe_use(uuid) from public,anon,authenticated;

create or replace function private.owner_consume_recipe_order(p_order uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders;p uuid;u uuid;needs jsonb;snap jsonb;enabled boolean;order_lines jsonb;begin
 select * into o from public.orders where id=p_order for update;
 if not found or o.status in('Cancelled','Rejected')then raise exception 'Eligible order required for recipe usage';end if;
 select property_id into p from public.bite_property_outlets where restaurant_id=o.restaurant_id;
 if p is null then return jsonb_build_object('status','unmapped');end if;
 if auth.uid() is not null and p_actor is distinct from auth.uid()then raise exception 'Recipe actor mismatch' using errcode='42501';end if;
 select id into u from private.owner_recipe_uses where restaurant_id=o.restaurant_id and source_id=o.id::text;
 if found then return (select jsonb_build_object('id',id,'status',status)from private.owner_recipe_uses where id=u);end if;
 select 'inventory'=any(capabilities) into enabled from public.bite_properties where id=p;
 if to_regclass('public.bite_owner_room_pos_snapshots')is not null then execute 'select quote->''lines'' from public.bite_owner_room_pos_snapshots where order_id=$1 and restaurant_id=$2 and property_id=$3'into order_lines using o.id,o.restaurant_id,p;end if;
 if order_lines is null then select coalesce(jsonb_agg(jsonb_build_object('menu_item_id',oi.menu_item_id,'quantity',oi.quantity)),'[]')into order_lines from public.order_items oi where oi.order_id=o.id;end if;
 select coalesce(jsonb_object_agg(k,q),'{}') into needs from(
  select ing->>'stockId' k,round(sum((ing->>'quantity')::numeric*(oi->>'quantity')::numeric/r.servings),3)q
  from jsonb_array_elements(order_lines)oi join private.owner_recipes r on r.restaurant_id=o.restaurant_id and r.menu_item_id=nullif(oi->>'menu_item_id','')::uuid
  cross join lateral jsonb_array_elements(r.ingredients)ing group by ing->>'stockId')n;
 select coalesce(jsonb_agg(jsonb_build_object('recipeId',r.id,'version',r.version,'menuItemId',r.menu_item_id,'quantity',(oi->>'quantity')::numeric,'ingredients',r.ingredients,'servings',r.servings)),'[]')into snap
 from jsonb_array_elements(order_lines)oi join private.owner_recipes r on r.restaurant_id=o.restaurant_id and r.menu_item_id=nullif(oi->>'menu_item_id','')::uuid;
 if needs='{}'::jsonb then return jsonb_build_object('status','unmapped');end if;
 insert into private.owner_recipe_uses(restaurant_id,property_id,source_id,order_id,day,needs,recipe_snapshot,status,note,created_by)
 values(o.restaurant_id,p,o.id::text,o.id,private.owner_ops_business_day(o.order_date),needs,snap,case when enabled then 'blocked' else 'skipped'end,
 case when enabled then 'Awaiting stock check'else 'Inventory disabled when source posted; no automatic catch-up.'end,p_actor) returning id into u;
 return private.owner_apply_recipe_use(u);
end$$;
revoke all on function private.owner_consume_recipe_order(uuid,uuid) from public,anon,authenticated;
create or replace function private.owner_ops_ledger(p_property uuid,p_from date,p_to date)
returns table(id text,day date,kind text,source text,amount_paise bigint,method text,ref text,description text,direction text,deposit_applied boolean,customer_id uuid)
language sql stable security definer set search_path='' as $$
 with entries as(
 select 'cashbook:'||c.entry_id::text id,c.entry_date as day,
 case when c.direction='in'then 'collection'when c.source_type='order_refund'then 'refund'else 'expense'end kind,
 case when c.source_type='employee_payment'then 'payroll'when c.source_type in('purchase','supplier_payment')then 'supplier'else 'pos'end source,
 (c.amount*100)::bigint amount_paise,case c.payment_method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(c.payment_method)end method,
 c.source_id::text ref,c.description,c.direction,false deposit_applied,null::uuid customer_id
 from public.restaurant_cashbook_entries c where exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=c.restaurant_id)
 union all
 select 'folio:'||e.id,private.owner_ops_business_day(e.created_at),case e.kind when 'deposit_hold'then 'deposit-in'when 'deposit_return'then 'deposit-out'when 'deposit_apply'then 'transfer'when 'refund'then 'refund'else 'collection'end,
 'hotel',(e.amount*100)::bigint,case e.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.method)end,e.folio_id::text,e.description,
 case when e.kind in('refund','deposit_return','deposit_apply')then 'out'else 'in'end,e.kind='deposit_apply',null::uuid
 from public.bite_folio_entries e where e.property_id=p_property and e.status='confirmed'and e.kind in('payment','advance','refund','deposit_hold','deposit_return','deposit_apply')
 union all
 select 'property-expense:'||e.id,e.expense_date,'expense','hotel',(e.amount*100)::bigint,case e.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.method)end,e.id::text,e.description,'out',false,null::uuid from public.bite_property_expenses e where e.property_id=p_property
 union all
 select 'daybook:'||e.id,e.entry_date,case when e.kind in('expense','salary_payment','staff_advance')then 'expense'when e.kind in('transfer_in','transfer_out')then 'transfer'when e.kind='salary_expense'then 'noncash'else 'collection'end,'manual',(e.amount*100)::bigint,
 case e.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.method)end,e.id::text,e.description,
 case when e.kind in('expense','salary_payment','staff_advance','transfer_out')then 'out'when e.kind='salary_expense'then 'noncash'else 'in'end,false,null::uuid from public.bite_daily_book_entries e where e.property_id=p_property
 union all
 select 'sale:'||o.id,private.owner_ops_business_day(o.order_date),'sale',case when o.channel~*'own platform|website|^web$'then 'online'else 'pos'end,
 ((case when o.channel~*'own platform|website|^web$'then
   coalesce((select f.commissionable_food_value from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id),0)
  else greatest(o.amount-o.waived_off_amount-coalesce((select sum(r.cancelled_sale_amount)from public.restaurant_order_refunds r where r.order_id=o.id and r.restaurant_id=o.restaurant_id),0),0)end)*100)::bigint,
 null,o.id::text,case when o.channel~*'own platform|website|^web$'then 'Online food value · '||coalesce(o.order_code,o.id::text)else coalesce(o.order_code,'POS sale')end,'noncash',false,o.restaurant_customer_id
 from public.orders o where not o.is_demo and o.status not in('Cancelled','Rejected')and exists(select 1 from public.bite_property_outlets po where po.property_id=p_property and po.restaurant_id=o.restaurant_id)
 and not exists(select 1 from public.bite_folio_entries e where e.property_id=p_property and e.source_order_id=o.id)
 and(o.channel!~*'own platform|website|^web$'or exists(select 1 from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.payment_status in('paid','partially_refunded','refunded')))
 union all
 select 'hotel-sale:'||f.id,private.owner_ops_business_day(f.settled_at),'sale','hotel',(coalesce((f.invoice_snapshot->'totals'->>'charges')::numeric,0)*100)::bigint,null,f.id::text,coalesce(f.invoice_number,'Final hotel bill'),'noncash',false,null::uuid
 from public.bite_folios f where f.property_id=p_property and f.status='settled'
 )select * from entries where day between p_from and p_to order by day,id
$$;
revoke all on function private.owner_ops_ledger(uuid,date,date) from public,anon,authenticated;

create or replace function private.owner_ops_expense_pay(p_bill uuid,p_amount numeric,p_day date,p_method text,p_ref text)
returns uuid language plpgsql security definer set search_path='' as $$
declare b private.owner_expense_bills;paid numeric;eid uuid;aid uuid;begin
 select * into b from private.owner_expense_bills where id=p_bill for update;
 if not found then raise exception 'Expense bill not found';end if;
 if p_day<b.bill_date or p_day>(now()at time zone 'Asia/Kolkata')::date or p_method is null then raise exception 'Valid payment date and method required';end if;
 select coalesce(sum(amount),0)into paid from private.owner_expense_allocations where bill_id=b.id;
 if p_amount<=0 or p_amount>b.amount-paid then raise exception 'Payment exceeds remaining expense';end if;
 perform private.owner_ops_assert_open_day(b.property_id,p_day);
 if b.workspace='restaurant' then
  if not public.has_restaurant_role(b.restaurant_id,array['owner'])then raise exception 'Restaurant owner required for expense payment'using errcode='42501';end if;
  insert into public.restaurant_expenses(restaurant_id,expense_date,category,title,amount,payment_method,description,created_by)
  values(b.restaurant_id,p_day,'Other',b.title,p_amount,p_method,'Expense bill '||b.id||' · '||p_ref,auth.uid())returning id into eid;
  insert into private.owner_expense_allocations(bill_id,amount,payment_date,method,reference,restaurant_expense_id,created_by)values(b.id,p_amount,p_day,p_method,p_ref,eid,auth.uid())returning id into aid;
 else
  if not private.bite_staff_can(b.property_id,'expenses')and not private.bite_staff_can(b.property_id,'expense_entry')then raise exception 'Expense permission required'using errcode='42501';end if;
  insert into public.bite_property_expenses(property_id,description,amount,expense_date,method,created_by)values(b.property_id,b.title||' · '||p_ref,p_amount,p_day,p_method,auth.uid())returning id into eid;
  insert into private.owner_expense_allocations(bill_id,amount,payment_date,method,reference,property_expense_id,created_by)values(b.id,p_amount,p_day,p_method,p_ref,eid,auth.uid())returning id into aid;
 end if;
 return aid;
end$$;
revoke all on function private.owner_ops_expense_pay(uuid,numeric,date,text,text) from public,anon,authenticated;

create or replace function public.owner_operations_command(p_property uuid,p_restaurant uuid,p_action text,p_payload jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare
 rights jsonb;prior private.owner_operation_requests;result jsonb:='{}';before_value jsonb;after_value jsonb;
 id uuid:=nullif(p_payload->>'id','')::uuid;eid uuid;sid uuid;pid uuid;rid uuid;lid uuid;v_id uuid;day date:=coalesce(nullif(p_payload->>'day','')::date,(now()at time zone 'Asia/Kolkata')::date);
 amount numeric;paid numeric;available numeric;n numeric;delta numeric;total numeric;method text:=private.owner_ops_method(p_payload->>'method');
 b private.owner_expense_bills;purchase public.restaurant_purchases;line public.restaurant_purchase_items;item public.restaurant_inventory_items;
 emp public.restaurant_employees;att public.restaurant_employee_attendance;leave_row public.restaurant_employee_leaves;draft private.owner_payroll_drafts;dr private.owner_payroll_draft_lines;
 j jsonb;v record;need text;month date;notes text:=btrim(coalesce(p_payload->>'note',p_payload->>'reason',''));source_hash text;entries jsonb;expected numeric;
begin
 if p_request is null or p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Request ID and object payload required';end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 -- Permission revocation uses this same property lock. Re-evaluate after waiting.
 perform 1 from public.bite_properties where id=p_property for update;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 need:=case when p_action in('purchase_save','purchase_receive','purchase_cancel','supplier_save','stock_save','stock_count','stock_waste','recipe_save','recipe_use','recipe_retry')then 'inventory'
 when p_action in('staff_save','staff_status','attendance_save','leave_save','leave_review','leave_cancel')then 'staff'
 when p_action in('payroll_prepare','payroll_line','payroll_approve','payroll_recall','staff_advance','salary_payment')then 'payroll'
 when p_action in('supplier_payment','settlement_review')then 'owner'
 when p_action in('customer_save','customer_due','customer_receipt')then 'customers'
 when p_action='expense_save'then 'expenseEntry'when p_action='expense_payment'then 'financeWrite'
 when p_action in('cash_close','cash_reopen')then 'closeDay'when p_action='report_preset'then 'finance'else null end;
 if need is null then raise exception 'Unknown operation';end if;
 if need='inventory'and not private.bite_staff_can(p_property,'stock_entry')then raise exception 'Stock entry permission required'using errcode='42501';end if;
 if need='staff'and not private.bite_staff_can(p_property,'staff_entry')then raise exception 'Staff entry permission required'using errcode='42501';end if;
 if not coalesce((rights->>need)::boolean,false)then raise exception 'Operation permission denied: %',need using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('owner_ops_request:'||p_request::text,0));
 select * into prior from private.owner_operation_requests where request_id=p_request;
 if found then
  if prior.property_id<>p_property or prior.restaurant_id is distinct from p_restaurant or prior.actor_id<>auth.uid()or prior.action<>p_action or prior.payload<>p_payload then raise exception 'Request ID already used for different details'using errcode='23505';end if;
  return prior.result;
 end if;
 if day>(now()at time zone 'Asia/Kolkata')::date and p_action not in('leave_save','attendance_save')then raise exception 'Accounting date cannot be in the future';end if;
 if length(notes)>2000 then raise exception 'Note is too long';end if;

 if p_action='supplier_save' then
  if length(btrim(p_payload->>'name'))not between 2 and 120 then raise exception 'Supplier name must be 2 to 120 characters';end if;
  if id is not null then
   select to_jsonb(s)into before_value from public.restaurant_suppliers s where s.id=id and s.restaurant_id=p_restaurant for update;
   if not found then raise exception 'Supplier not found in selected outlet';end if;
   update public.restaurant_suppliers set name=btrim(p_payload->>'name'),phone=nullif(p_payload->>'contact',''),notes=notes,owner_category=coalesce(p_payload->>'category','')where restaurant_suppliers.id=id;
  else
   insert into public.restaurant_suppliers(restaurant_id,name,phone,notes,owner_category,created_by)values(p_restaurant,btrim(p_payload->>'name'),nullif(p_payload->>'contact',''),notes,coalesce(p_payload->>'category',''),auth.uid())returning restaurant_suppliers.id into id;
   amount:=private.owner_ops_amount(p_payload,'opening',true);
   if amount>0 then insert into public.restaurant_purchases(restaurant_id,supplier_id,purchase_date,invoice_number,total_amount,paid_amount,payment_method,notes,created_by)values(p_restaurant,id,day,'Opening payable',amount,0,'Unpaid','Opening payable entered with supplier',auth.uid());end if;
  end if;
 elsif p_action='purchase_save' then
  sid:=(p_payload->>'supplierId')::uuid;
  if not exists(select 1 from public.restaurant_suppliers where restaurant_id=p_restaurant and restaurant_suppliers.id=sid)then raise exception 'Select this outlet supplier';end if;
  if jsonb_typeof(p_payload->'lines')<>'array'or jsonb_array_length(p_payload->'lines')not between 1 and 100 then raise exception 'Enter 1 to 100 purchase lines';end if;
  if length(btrim(coalesce(p_payload->>'reference','')))not between 1 and 100 then raise exception 'Invoice reference is required';end if;
  if exists(select 1 from public.restaurant_purchases p where p.restaurant_id=p_restaurant and p.supplier_id=sid and p.id is distinct from id and lower(btrim(p.invoice_number))=lower(btrim(p_payload->>'reference')))then raise exception 'Supplier invoice reference already exists';end if;
  if id is not null then
   select * into purchase from public.restaurant_purchases where restaurant_purchases.id=id and restaurant_id=p_restaurant for update;
   if not found or purchase.owner_receiving_mode<>'deferred'or purchase.owner_cancelled_at is not null then raise exception 'Only an open deferred purchase can be edited';end if;
   if purchase.updated_at is distinct from (p_payload->>'expectedUpdated')::timestamptz then raise exception 'Purchase changed; reopen current bill';end if;
   if purchase.paid_amount>0 or exists(select 1 from public.restaurant_supplier_payments where purchase_id=id)or exists(select 1 from private.owner_purchase_receipts where purchase_id=id)then raise exception 'Received or paid purchase cannot be edited';end if;
   before_value:=to_jsonb(purchase);delete from public.restaurant_purchase_items where purchase_id=id;
  else
   insert into public.restaurant_purchases(restaurant_id,supplier_id,purchase_date,invoice_number,total_amount,payment_method,notes,created_by,owner_receiving_mode)
   values(p_restaurant,sid,day,btrim(p_payload->>'reference'),0,'Unpaid',notes,auth.uid(),'deferred')returning restaurant_purchases.id into id;
  end if;
  if (select count(*)from jsonb_array_elements(p_payload->'lines'))<>(select count(distinct x->>'stockId')from jsonb_array_elements(p_payload->'lines')x)then raise exception 'Each purchase stock item must be unique';end if;
  for j in select x from jsonb_array_elements(p_payload->'lines')x order by x->>'stockId' loop
   select * into item from public.restaurant_inventory_items where restaurant_id=p_restaurant and restaurant_inventory_items.id=(j->>'stockId')::uuid and is_active for update;
   if not found then raise exception 'Active stock item in this outlet required';end if;
   n:=(j->>'quantity')::numeric;amount:=(j->>'ratePaise')::numeric/100;
   if n is null or n<=0 or n<>round(n,3)or amount is null or amount<0 or amount<>round(amount,2)then raise exception 'Enter valid quantity and unit cost';end if;
   insert into public.restaurant_purchase_items(purchase_id,restaurant_id,item_name,quantity,unit,unit_cost,inventory_item_id)values(id,p_restaurant,item.name,n,item.unit,amount,item.id);
  end loop;
  select sum(line_total)into total from public.restaurant_purchase_items where purchase_id=id;
  update public.restaurant_purchases set supplier_id=sid,purchase_date=day,invoice_number=btrim(p_payload->>'reference'),notes=notes,total_amount=total,updated_at=now()where restaurant_purchases.id=id;
 elsif p_action='purchase_receive' then
  select * into purchase from public.restaurant_purchases where restaurant_purchases.id=id and restaurant_id=p_restaurant for update;
  if not found or purchase.owner_receiving_mode<>'deferred'or purchase.owner_cancelled_at is not null then raise exception 'Open deferred purchase required';end if;
  if day<purchase.purchase_date or length(notes)<3 then raise exception 'Valid receipt date and delivery note required';end if;
  if jsonb_typeof(p_payload->'items')<>'array'or jsonb_array_length(p_payload->'items')not between 1 and 100 then raise exception 'Receipt lines required';end if;
  if (select count(*)from jsonb_array_elements(p_payload->'items'))<>(select count(distinct x->>'lineId')from jsonb_array_elements(p_payload->'items')x)then raise exception 'Duplicate receipt line';end if;
  insert into private.owner_purchase_receipts(restaurant_id,purchase_id,receipt_date,note,request_id,created_by)values(p_restaurant,id,day,notes,p_request,auth.uid())returning owner_purchase_receipts.id into rid;
  total:=0;
  for j in select x from jsonb_array_elements(p_payload->'items')x order by x->>'stockId'loop
   select * into line from public.restaurant_purchase_items where restaurant_purchase_items.id=(j->>'lineId')::uuid and purchase_id=id and restaurant_id=p_restaurant for update;
   if not found or line.inventory_item_id is distinct from (j->>'stockId')::uuid then raise exception 'Purchase line does not belong to selected bill';end if;
   select coalesce(sum(quantity),0)into paid from private.owner_purchase_receipt_lines where purchase_item_id=line.id;
   if paid is distinct from (j->>'expectedReceived')::numeric then raise exception 'Received quantity changed; reload delivery review';end if;
   n:=(j->>'quantity')::numeric;
   if n is null or n<0 or n<>round(n,3)or n>line.quantity-paid then raise exception 'Receipt exceeds remaining quantity';end if;
   if n=0 then continue;end if;
   insert into private.owner_purchase_receipt_lines(receipt_id,purchase_item_id,inventory_item_id,quantity)values(rid,line.id,line.inventory_item_id,n)returning owner_purchase_receipt_lines.id into lid;
   insert into public.restaurant_stock_movements(restaurant_id,inventory_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by,owner_receipt_line_id)
   values(p_restaurant,line.inventory_item_id,'purchase',n,line.unit_cost,day,purchase.invoice_number,notes,auth.uid(),lid);
   total:=total+n;
  end loop;
  if total=0 then raise exception 'Receive at least one positive quantity';end if;
  result:=jsonb_build_object('id',id,'receiptId',rid);
 elsif p_action='purchase_cancel' then
  select * into purchase from public.restaurant_purchases where restaurant_purchases.id=id and restaurant_id=p_restaurant for update;
  if not found or purchase.owner_receiving_mode<>'deferred'or purchase.owner_cancelled_at is not null then raise exception 'Open deferred purchase required';end if;
  if length(notes)<8 or purchase.paid_amount>0 or exists(select 1 from private.owner_purchase_receipts where purchase_id=id)or exists(select 1 from public.restaurant_supplier_payments where purchase_id=id)then raise exception 'Clear reason required; paid/received purchase cannot be cancelled';end if;
  before_value:=to_jsonb(purchase);update public.restaurant_purchases set owner_cancelled_at=now(),owner_cancel_reason=notes where restaurant_purchases.id=id;
 elsif p_action='supplier_payment' then
  pid:=nullif(p_payload->>'billId','')::uuid;amount:=private.owner_ops_amount(p_payload,'amount');
  if exists(select 1 from private.owner_expense_bills where owner_expense_bills.id=pid and property_id=p_property and supplier_id=id)then
   v_id:=private.owner_ops_expense_pay(pid,amount,day,method,btrim(p_payload->>'reference'));
  else
   if not exists(select 1 from public.restaurant_purchases where restaurant_purchases.id=pid and restaurant_id=p_restaurant and supplier_id=id and owner_cancelled_at is null)then raise exception 'Choose this supplier unpaid bill';end if;
   v_id:=public.record_restaurant_supplier_payment(p_restaurant,pid,amount,day,method,p_request,btrim(p_payload->>'reference'));
  end if;
  result:=jsonb_build_object('id',v_id,'supplierId',id);
 elsif p_action='expense_save' then
  amount:=private.owner_ops_amount(p_payload,'amount');
  if p_payload->>'workspace' not in('hotel','restaurant','shared')then raise exception 'Select a valid expense workspace';end if;
  if p_payload->>'workspace'='restaurant'and not public.has_restaurant_role(p_restaurant,array['owner'])then raise exception 'Restaurant owner required for expense bills'using errcode='42501';end if;
  if p_payload->>'workspace' in('hotel','shared')and not private.bite_staff_can(p_property,'expense_entry')and not private.bite_can(p_property,'expenses')then raise exception 'Property expense permission required'using errcode='42501';end if;
  sid:=nullif(p_payload->>'supplierId','')::uuid;
  if sid is not null and not exists(select 1 from public.restaurant_suppliers s where s.id=sid and s.restaurant_id=p_restaurant)then raise exception 'Supplier outside selected outlet';end if;
  if id is not null then
   if not coalesce((rights->>'finance')::boolean,false)then raise exception 'Expense history edit permission required'using errcode='42501';end if;
   select * into b from private.owner_expense_bills where owner_expense_bills.id=id and property_id=p_property for update;
   if not found then
    -- Historical paid entries keep immutable money/date. Metadata amendments are audited.
    select to_jsonb(e)into before_value from public.restaurant_expenses e where e.id=id and e.restaurant_id=p_restaurant for update;
    if found then
     if not public.has_restaurant_role(p_restaurant,array['owner'])or amount<>(before_value->>'amount')::numeric or day<>(before_value->>'expense_date')::date then raise exception 'Paid historical amount/date are immutable';end if;
     update public.restaurant_expenses set title=btrim(p_payload->>'title'),description=notes where restaurant_expenses.id=id;
    else
     select to_jsonb(e)into before_value from public.bite_property_expenses e where e.id=id and e.property_id=p_property for update;
     if not found or amount<>(before_value->>'amount')::numeric or day<>(before_value->>'expense_date')::date then raise exception 'Paid historical expense not found or amount/date changed';end if;
     update public.bite_property_expenses set description=btrim(p_payload->>'title')where bite_property_expenses.id=id;
    end if;
   else
    before_value:=to_jsonb(b);
    if b.updated_at is distinct from nullif(p_payload->>'expectedUpdated','')::timestamptz then raise exception 'Expense changed; reload current record';end if;
    select coalesce(sum(a.amount),0)into paid from private.owner_expense_allocations a where a.bill_id=id;
    if amount<paid or (paid>0 and (b.workspace<>p_payload->>'workspace'or b.supplier_id is distinct from sid or b.bill_date<>day))then raise exception 'Paid expense identity is immutable and total cannot be below payments';end if;
    update private.owner_expense_bills set title=btrim(p_payload->>'title'),category=p_payload->>'category',workspace=p_payload->>'workspace',supplier_id=sid,bill_date=day,amount=amount,note=notes,updated_at=now()where owner_expense_bills.id=id;
   end if;
  else
   insert into private.owner_expense_bills(property_id,restaurant_id,supplier_id,title,category,workspace,bill_date,amount,note,created_by)
   values(p_property,p_restaurant,sid,btrim(p_payload->>'title'),coalesce(p_payload->>'category','Other'),p_payload->>'workspace',day,amount,notes,auth.uid())returning owner_expense_bills.id into id;
   if coalesce(p_payload->>'initialMethod','unpaid')<>'unpaid'then perform private.owner_ops_expense_pay(id,amount,day,private.owner_ops_method(p_payload->>'initialMethod'),'Paid at bill entry');end if;
  end if;
  if nullif(p_payload->>'receiptPath','')is not null then
   if split_part(p_payload->>'receiptPath','/',1)<>p_property::text or not exists(select 1 from storage.objects where bucket_id='bite-owner-receipts'and name=p_payload->>'receiptPath')then raise exception 'Confirmed private receipt upload required';end if;
   insert into private.owner_expense_attachments(expense_id,property_id,path,name,mime_type,updated_by)values(id,p_property,p_payload->>'receiptPath',p_payload->>'receiptName',p_payload->>'receiptType',auth.uid())
   on conflict(expense_id)do update set path=excluded.path,name=excluded.name,mime_type=excluded.mime_type,updated_by=excluded.updated_by,updated_at=now();
  end if;
 elsif p_action='expense_payment' then
  select * into b from private.owner_expense_bills where owner_expense_bills.id=id and property_id=p_property for update;
  if not found then raise exception 'Unpaid expense bill not found';end if;
  v_id:=private.owner_ops_expense_pay(id,private.owner_ops_amount(p_payload,'amount'),day,method,btrim(p_payload->>'reference'));result:=jsonb_build_object('id',id,'paymentId',v_id);
 elsif p_action in('customer_save','customer_due','customer_receipt')then
  if p_action<>'customer_receipt'and not public.has_restaurant_role(p_restaurant,array['owner','manager'])then raise exception 'Customer management requires owner or manager'using errcode='42501';end if;
  if p_action='customer_save'then
   if length(btrim(p_payload->>'name'))not between 2 and 120 then raise exception 'Customer name must be 2 to 120 characters';end if;
   if id is not null then
    select to_jsonb(c)into before_value from public.restaurant_customers c where c.id=id and c.restaurant_id=p_restaurant for update;
    if not found then raise exception 'Customer not found';end if;
    update public.restaurant_customers set full_name=btrim(p_payload->>'name'),notes=notes where restaurant_customers.id=id;
   else
    insert into public.restaurant_customers(restaurant_id,full_name,notes,status,created_by)values(p_restaurant,btrim(p_payload->>'name'),notes,'Active',auth.uid())returning restaurant_customers.id into id;
    amount:=private.owner_ops_amount(p_payload,'opening',true);
    if amount>0 then insert into public.restaurant_customer_ledger_entries(restaurant_id,customer_id,entry_date,entry_type,amount,reference,description,created_by)values(p_restaurant,id,day,'debit',amount,'Opening balance','Opening balance; not a new sale',auth.uid());end if;
   end if;
  else
   perform 1 from public.restaurant_customers where restaurant_customers.id=id and restaurant_id=p_restaurant and status='Active'for update;
   if not found then raise exception 'Active customer in this outlet required';end if;
   amount:=private.owner_ops_amount(p_payload,'amount');
   if p_action='customer_due'then
    if length(btrim(coalesce(p_payload->>'reference',''))) <3 or length(notes)<3 then raise exception 'Source reference and reason required';end if;
    insert into public.restaurant_customer_ledger_entries(restaurant_id,customer_id,entry_date,entry_type,amount,reference,description,created_by)values(p_restaurant,id,day,'debit',amount,p_payload->>'reference',notes,auth.uid())returning restaurant_customer_ledger_entries.id into v_id;
   else
    if not private.bite_staff_can(p_property,'payment_entry')then raise exception 'Payment entry permission required'using errcode='42501';end if;
    v_id:=public.record_restaurant_khata_receipt(p_restaurant,id,amount,day,method,p_request,coalesce(p_payload->>'reference',''),coalesce(p_payload->>'note',''),false);
   end if;
   result:=jsonb_build_object('id',id,'entryId',v_id);
  end if;
 elsif p_action='stock_save'then
  n:=coalesce(nullif(p_payload->>'min','')::numeric,0);amount:=private.owner_ops_amount(p_payload,'rate',true);
  if n<0 or n<>round(n,3)or length(btrim(coalesce(p_payload->>'name','')))not between 1 and 160 then raise exception 'Valid stock name and reorder level required';end if;
  if id is not null then
   select * into item from public.restaurant_inventory_items where restaurant_inventory_items.id=id and restaurant_id=p_restaurant for update;
   if not found then raise exception 'Stock item not found';end if;before_value:=to_jsonb(item);
   update public.restaurant_inventory_items set name=btrim(p_payload->>'name'),category=p_payload->>'category',reorder_level=n,owner_unit_cost=amount where restaurant_inventory_items.id=id;
  else
   if p_payload->>'unit'not in('kg','L','pcs')then raise exception 'Choose a supported base unit';end if;
   insert into public.restaurant_inventory_items(restaurant_id,name,category,unit,reorder_level,owner_unit_cost,created_by)values(p_restaurant,btrim(p_payload->>'name'),p_payload->>'category',p_payload->>'unit',n,amount,auth.uid())returning restaurant_inventory_items.id into id;
   n:=coalesce((p_payload->>'opening')::numeric,0);if n<0 or n<>round(n,3)then raise exception 'Opening quantity must be nonnegative with 3 decimals';end if;
   if n>0 then insert into public.restaurant_stock_movements(restaurant_id,inventory_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by)values(p_restaurant,id,'opening',n,amount,day,'Opening quantity','Initial stock quantity',auth.uid());end if;
  end if;
 elsif p_action in('stock_count','stock_waste')then
  if p_action='stock_waste'then id:=(p_payload->>'stockId')::uuid;end if;
  select * into item from public.restaurant_inventory_items where restaurant_inventory_items.id=id and restaurant_id=p_restaurant and is_active for update;
  if not found then raise exception 'Active stock item required';end if;
  n:=private.owner_ops_stock_quantity(id);before_value:=jsonb_build_object('quantity',n);
  if n is distinct from coalesce((p_payload->>'before')::numeric,(p_payload->>'expected')::numeric)then raise exception 'Stock changed. Reopen quantity review.';end if;
  if length(notes)<3 or length(btrim(coalesce(p_payload->>'reason','')))<3 then raise exception 'Reason and review note required';end if;
  if p_action='stock_count'then total:=(p_payload->>'after')::numeric;else total:=n-(p_payload->>'quantity')::numeric;end if;
  if total is null or total<0 or total<>round(total,3)or (p_action='stock_waste'and total>=n)then raise exception 'Invalid count or wastage exceeds available quantity';end if;
  delta:=total-n;
  if delta<>0 then
   insert into public.restaurant_stock_movements(restaurant_id,inventory_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by)
   values(p_restaurant,id,case when p_action='stock_waste'then 'wastage'when delta<0 then 'adjustment_out'else 'adjustment_in'end,abs(delta),item.owner_unit_cost,day,p_request::text,p_payload->>'reason'||': '||notes,auth.uid())returning restaurant_stock_movements.id into v_id;
  end if;
  insert into private.owner_stock_reviews(property_id,restaurant_id,item_id,kind,day,before_quantity,after_quantity,unit_cost,reason,note,movement_id,created_by)
  values(p_property,p_restaurant,id,case when p_action='stock_count'then 'count'else 'waste'end,day,n,total,item.owner_unit_cost,p_payload->>'reason',notes,v_id,auth.uid());
  result:=jsonb_build_object('id',id,'before',n,'after',total,'movementId',v_id);
 elsif p_action='recipe_save'then
  sid:=(p_payload->>'menuId')::uuid;n:=(p_payload->>'servings')::numeric;
  if n is null or n<=0 or n<>round(n,3)or jsonb_typeof(p_payload->'ingredients')<>'array'or jsonb_array_length(p_payload->'ingredients')not between 1 and 100 then raise exception 'Recipe servings and ingredients required';end if;
  if not exists(select 1 from public.menu_items where menu_items.id=sid and restaurant_id=p_restaurant)then raise exception 'Menu item outside selected outlet';end if;
  if(select count(*)from jsonb_array_elements(p_payload->'ingredients'))<>(select count(distinct x->>'stockId')from jsonb_array_elements(p_payload->'ingredients')x)then raise exception 'Duplicate recipe ingredient';end if;
  for j in select x from jsonb_array_elements(p_payload->'ingredients')x loop
   if (j->>'quantity')::numeric<=0 or (j->>'quantity')::numeric<>round((j->>'quantity')::numeric,3)or not exists(select 1 from public.restaurant_inventory_items where restaurant_inventory_items.id=(j->>'stockId')::uuid and restaurant_id=p_restaurant and is_active)then raise exception 'Valid active ingredients required';end if;
  end loop;
  if id is not null then
   select to_jsonb(r)into before_value from private.owner_recipes r where r.id=id and restaurant_id=p_restaurant for update;if not found then raise exception 'Recipe not found';end if;
   update private.owner_recipes set name=p_payload->>'name',menu_item_id=sid,servings=n,ingredients=p_payload->'ingredients',note=notes,version=version+1,updated_at=now()where owner_recipes.id=id;
  else
   insert into private.owner_recipes(restaurant_id,menu_item_id,name,servings,ingredients,note,created_by)values(p_restaurant,sid,p_payload->>'name',n,p_payload->'ingredients',notes,auth.uid())returning owner_recipes.id into id;
  end if;
 elsif p_action='recipe_use'then
  select to_jsonb(r)into j from private.owner_recipes r where r.id=id and restaurant_id=p_restaurant for share;if not found then raise exception 'Recipe not found';end if;
  n:=(p_payload->>'portions')::numeric;if n is null or n<=0 or n<>round(n,3)or length(btrim(coalesce(p_payload->>'reference','')))<3 then raise exception 'Portions and unique batch reference required';end if;
  select jsonb_object_agg(x->>'stockId',round((x->>'quantity')::numeric*n/(j->>'servings')::numeric,3))into entries from jsonb_array_elements(j->'ingredients')x;
  insert into private.owner_recipe_uses(restaurant_id,property_id,source_id,day,needs,recipe_snapshot,status,note,created_by)
  values(p_restaurant,p_property,'batch:'||btrim(p_payload->>'reference'),day,entries,jsonb_build_array(j),'blocked','Manual preparation; no new sale',auth.uid())returning owner_recipe_uses.id into id;
  result:=private.owner_apply_recipe_use(id);
 elsif p_action='recipe_retry'then
  perform 1 from private.owner_recipe_uses where owner_recipe_uses.id=id and property_id=p_property and restaurant_id=p_restaurant for update;if not found then raise exception 'Usage not found';end if;
  result:=private.owner_apply_recipe_use(id);
 elsif p_action='staff_save'then
  amount:=private.owner_ops_amount(p_payload,'salary',true);
  if length(btrim(coalesce(p_payload->>'name','')))not between 2 and 120 then raise exception 'Employee name must be 2 to 120 characters';end if;
  if id is not null then
   select * into emp from public.restaurant_employees where restaurant_employees.id=id and restaurant_id=p_restaurant for update;
   if not found then raise exception 'Employee not found';end if;before_value:=to_jsonb(emp);
   if not (rights->>'payroll')::boolean and amount<>emp.salary_amount then raise exception 'Salary edit permission required'using errcode='42501';end if;
   update public.restaurant_employees set full_name=btrim(p_payload->>'name'),position=p_payload->>'role',joining_date=(p_payload->>'joined')::date,salary_amount=amount,notes=notes where restaurant_employees.id=id;
  else
   if not (rights->>'payroll')::boolean and amount<>0 then raise exception 'Salary input requires owner permission'using errcode='42501';end if;
   insert into public.restaurant_employees(restaurant_id,full_name,position,joining_date,salary_amount,salary_period,status,notes,created_by)
   values(p_restaurant,btrim(p_payload->>'name'),p_payload->>'role',(p_payload->>'joined')::date,amount,'Monthly','Active',notes,auth.uid())returning restaurant_employees.id into id;
  end if;
 elsif p_action='staff_status'then
  select to_jsonb(e)into before_value from public.restaurant_employees e where e.id=id and restaurant_id=p_restaurant for update;
  if not found or length(notes)<3 then raise exception 'Employee and reason required';end if;
  update public.restaurant_employees set status=case when(p_payload->>'active')::boolean then 'Active'else 'Inactive'end,updated_at=now()where restaurant_employees.id=id;
 elsif p_action='attendance_save'then
  select * into emp from public.restaurant_employees where restaurant_employees.id=id and restaurant_id=p_restaurant for update;
  if not found or day<emp.joining_date or day>(now()at time zone 'Asia/Kolkata')::date then raise exception 'Employee and valid attendance date required';end if;
  if exists(select 1 from public.restaurant_employee_leaves where employee_id=id and status='Approved'and owner_cancelled_at is null and day between start_date and end_date)then raise exception 'Approved leave exists. Review leave first.';end if;
  select * into att from public.restaurant_employee_attendance where employee_id=id and attendance_date=day for update;
  if found then
   before_value:=to_jsonb(att);
   if att.updated_at is distinct from nullif(p_payload->>'expectedUpdated','')::timestamptz or length(notes)<3 then raise exception 'Attendance changed or correction reason missing';end if;
  elsif nullif(p_payload->>'expectedUpdated','')is not null then raise exception 'Attendance record changed';end if;
  if p_payload->>'status'not in('Present','Absent','Half-day','Holiday')then raise exception 'Choose attendance status';end if;
  if p_payload->>'status'in('Absent','Holiday')and(nullif(p_payload->>'inTime','')is not null or nullif(p_payload->>'outTime','')is not null)then raise exception 'Absent/Holiday must not have working times';end if;
  if nullif(p_payload->>'inTime','')is not null and nullif(p_payload->>'outTime','')is not null and(p_payload->>'outTime')::time<=(p_payload->>'inTime')::time then raise exception 'Out time must follow in time';end if;
  insert into public.restaurant_employee_attendance(restaurant_id,employee_id,attendance_date,status,check_in,check_out,notes,recorded_by)
  values(p_restaurant,id,day,replace(p_payload->>'status','Half-day','Half Day'),nullif(p_payload->>'inTime','')::time,nullif(p_payload->>'outTime','')::time,notes,auth.uid())
  on conflict(employee_id,attendance_date)do update set status=excluded.status,check_in=excluded.check_in,check_out=excluded.check_out,notes=excluded.notes,recorded_by=excluded.recorded_by,updated_at=now()returning restaurant_employee_attendance.id into v_id;
  select to_jsonb(a)into after_value from public.restaurant_employee_attendance a where a.id=v_id;
  insert into private.owner_attendance_history(attendance_id,restaurant_id,before_value,after_value,reason,actor_id)values(v_id,p_restaurant,before_value,after_value,notes,auth.uid());
  result:=jsonb_build_object('id',v_id);
 elsif p_action='leave_save'then
  eid:=(p_payload->>'staffId')::uuid;
  select * into emp from public.restaurant_employees where restaurant_employees.id=eid and restaurant_id=p_restaurant and status='Active'for update;
  if not found or(p_payload->>'from')::date<emp.joining_date or(p_payload->>'to')::date<(p_payload->>'from')::date or(p_payload->>'to')::date-(p_payload->>'from')::date>366 or length(notes)<3 then raise exception 'Employee, leave dates and clear reason required';end if;
  if exists(select 1 from public.restaurant_employee_leaves where employee_id=eid and status='Approved'and owner_cancelled_at is null and start_date<=(p_payload->>'to')::date and end_date>=(p_payload->>'from')::date)then raise exception 'Leave overlaps an approved request';end if;
  insert into public.restaurant_employee_leaves(restaurant_id,employee_id,leave_type,start_date,end_date,reason,status,created_by)
  values(p_restaurant,eid,case when p_payload->>'type'='Unpaid'then 'Unpaid'else 'Other'end,(p_payload->>'from')::date,(p_payload->>'to')::date,notes,'Pending',auth.uid())returning restaurant_employee_leaves.id into id;
 elsif p_action in('leave_review','leave_cancel')then
  select * into leave_row from public.restaurant_employee_leaves where restaurant_employee_leaves.id=id and restaurant_id=p_restaurant;
  if not found then raise exception 'Leave not found';end if;
  perform 1 from public.restaurant_employees where restaurant_employees.id=leave_row.employee_id for update;
  select * into leave_row from public.restaurant_employee_leaves where restaurant_employee_leaves.id=id for update;
  if leave_row.updated_at is distinct from nullif(p_payload->>'expectedUpdated','')::timestamptz or length(notes)<3 then raise exception 'Leave changed or review reason missing';end if;
  before_value:=to_jsonb(leave_row);
  if p_action='leave_cancel'then
   if leave_row.status<>'Approved'or leave_row.owner_cancelled_at is not null then raise exception 'Only approved current leave can be cancelled';end if;
   update public.restaurant_employee_leaves set owner_cancelled_at=now(),owner_review_note=notes,approved_by=auth.uid(),updated_at=now()where restaurant_employee_leaves.id=id;
  else
   if leave_row.status<>'Pending'or p_payload->>'decision'not in('Approved','Declined')then raise exception 'Pending leave and valid decision required';end if;
   if p_payload->>'decision'='Approved'then
    if exists(select 1 from public.restaurant_employee_leaves l where l.employee_id=leave_row.employee_id and l.id<>id and l.status='Approved'and l.owner_cancelled_at is null and l.start_date<=leave_row.end_date and l.end_date>=leave_row.start_date)then raise exception 'Approved leave overlap';end if;
    if exists(select 1 from public.restaurant_employee_attendance a where a.employee_id=leave_row.employee_id and a.attendance_date between leave_row.start_date and leave_row.end_date and a.status in('Present','Half Day'))then raise exception 'Working attendance conflicts with leave. Correct it with a reason first.';end if;
   end if;
   update public.restaurant_employee_leaves set status=case when p_payload->>'decision'='Approved'then 'Approved'else 'Rejected'end,owner_review_note=notes,approved_by=auth.uid(),approved_at=now(),updated_at=now()where restaurant_employee_leaves.id=id;
  end if;
 elsif p_action='payroll_prepare'then
  month:=(p_payload->>'month'||'-01')::date;
  if month>=date_trunc('month',now()at time zone 'Asia/Kolkata')::date then raise exception 'Prepare a completed salary month';end if;
  if exists(select 1 from private.owner_payroll_drafts where restaurant_id=p_restaurant and owner_payroll_drafts.month=month)then raise exception 'Payroll draft already exists';end if;
  insert into private.owner_payroll_drafts(restaurant_id,month,created_by)values(p_restaurant,month,auth.uid())returning owner_payroll_drafts.id into id;
  for emp in select * from public.restaurant_employees where restaurant_id=p_restaurant and status='Active'and joining_date<(month+interval'1 month')::date order by restaurant_employees.id for update loop
   if exists(select 1 from public.restaurant_employee_salary_closings where employee_id=emp.id and period_month=month and owner_recalled_at is null)then continue;end if;
   select coalesce(sum(restaurant_employee_payments.amount),0)into paid from public.restaurant_employee_payments where employee_id=emp.id and period_month=month and payment_type in('Salary','Bonus');
   select greatest(coalesce(sum(restaurant_employee_payments.amount),0)-coalesce((select sum(advance_applied)from public.restaurant_employee_salary_closings where employee_id=emp.id and owner_recalled_at is null),0),0)into available from public.restaurant_employee_payments where employee_id=emp.id and payment_type='Advance'and payment_date<(month+interval'1 month')::date;
   insert into private.owner_payroll_draft_lines(draft_id,employee_id,earned,expected_paid,expected_available,advance,note)
   values(id,emp.id,case when emp.salary_period='Monthly'then emp.salary_amount else 0 end,paid,available,least(available,greatest(emp.salary_amount-paid,0)),'Review salary input, attendance and any deductions.');
  end loop;
  if not exists(select 1 from private.owner_payroll_draft_lines where draft_id=id)then raise exception 'No eligible unapproved employee in this month';end if;
 elsif p_action='payroll_line'then
  month:=(p_payload->>'month'||'-01')::date;eid:=(p_payload->>'staffId')::uuid;
  select * into draft from private.owner_payroll_drafts where restaurant_id=p_restaurant and owner_payroll_drafts.month=month for update;
  if not found or draft.status<>'draft'then raise exception 'Editable salary draft required';end if;
  perform 1 from public.restaurant_employees where restaurant_employees.id=eid and restaurant_id=p_restaurant for update;
  select * into dr from private.owner_payroll_draft_lines where draft_id=draft.id and employee_id=eid for update;
  if not found then raise exception 'Salary line not found';end if;
  amount:=private.owner_ops_amount(p_payload,'earned',true);n:=private.owner_ops_amount(p_payload,'bonus',true);delta:=private.owner_ops_amount(p_payload,'deduction',true);
  select coalesce(sum(ep.amount),0)into paid from public.restaurant_employee_payments ep where ep.employee_id=eid and ep.period_month=month and ep.payment_type in('Salary','Bonus');
  select greatest(coalesce(sum(ep.amount),0)-coalesce((select sum(c.advance_applied)from public.restaurant_employee_salary_closings c where c.employee_id=eid and c.owner_recalled_at is null),0),0)into available from public.restaurant_employee_payments ep where ep.employee_id=eid and ep.payment_type='Advance'and ep.payment_date<(month+interval'1 month')::date;
  if amount+n<delta+dr.advance+paid or dr.advance>available or length(notes)<8 then raise exception 'Review deductions, paid amounts and available advance with a clear note';end if;
  update private.owner_payroll_draft_lines set earned=amount,bonus=n,deduction=delta,expected_paid=paid,expected_available=available,note=notes,reviewed=true where draft_id=draft.id and employee_id=eid;
  id:=draft.id;
 elsif p_action='payroll_approve'then
  month:=(p_payload->>'month'||'-01')::date;
  select * into draft from private.owner_payroll_drafts where restaurant_id=p_restaurant and owner_payroll_drafts.month=month for update;
  if not found or draft.status<>'draft'or not coalesce((p_payload->>'confirmed')in('on','true'),false)then raise exception 'Draft and explicit approval confirmation required';end if;
  if exists(select 1 from private.owner_payroll_draft_lines where draft_id=draft.id and not reviewed)then raise exception 'Review every employee calculation first';end if;
  for dr in select * from private.owner_payroll_draft_lines where draft_id=draft.id order by employee_id for update loop
   v_id:=public.owner_close_employee_salary_month(p_restaurant,dr.employee_id,month,dr.earned,dr.bonus,dr.deduction,dr.advance,dr.expected_paid,dr.expected_available,gen_random_uuid(),dr.note);
   update private.owner_payroll_draft_lines set closing_id=v_id where draft_id=draft.id and employee_id=dr.employee_id;
  end loop;
  update private.owner_payroll_drafts set status='approved',updated_at=now()where owner_payroll_drafts.id=draft.id;id:=draft.id;
 elsif p_action='payroll_recall'then
  month:=(p_payload->>'month'||'-01')::date;
  select * into draft from private.owner_payroll_drafts where restaurant_id=p_restaurant and owner_payroll_drafts.month=month for update;
  if not found or draft.status<>'approved'or length(notes)<8 then raise exception 'Approved draft and clear recall reason required';end if;
  for dr in select * from private.owner_payroll_draft_lines where draft_id=draft.id order by employee_id for update loop
   perform 1 from public.restaurant_employees where restaurant_employees.id=dr.employee_id for update;
   if exists(select 1 from public.restaurant_employee_payments ep where ep.employee_id=dr.employee_id and ep.period_month=month and ep.payment_type in('Salary','Bonus'))then raise exception 'Paid payroll cannot be recalled';end if;
   if not exists(select 1 from public.restaurant_employee_salary_closings c where c.id=dr.closing_id and c.owner_recalled_at is null and c.salary_bonus_paid_at_close=0)then raise exception 'Salary approval changed or includes payment; reload';end if;
  end loop;
  for dr in select * from private.owner_payroll_draft_lines where draft_id=draft.id order by employee_id loop
   update public.restaurant_employee_salary_closings set owner_recalled_at=now(),owner_recalled_by=auth.uid(),owner_recall_reason=notes where restaurant_employee_salary_closings.id=dr.closing_id;
   insert into private.owner_payroll_recall_events(draft_id,closing_id,restaurant_id,reason,request_id,actor_id)values(draft.id,dr.closing_id,p_restaurant,notes,p_request,auth.uid());
  end loop;
  update private.owner_payroll_draft_lines set reviewed=false,closing_id=null where draft_id=draft.id;
  update private.owner_payroll_drafts set status='draft',updated_at=now()where owner_payroll_drafts.id=draft.id;id:=draft.id;
 elsif p_action in('staff_advance','salary_payment')then
  eid:=coalesce(nullif(p_payload->>'staffId','')::uuid,id);month:=(p_payload->>'month'||'-01')::date;amount:=private.owner_ops_amount(p_payload,'amount');
  select * into emp from public.restaurant_employees where restaurant_employees.id=eid and restaurant_id=p_restaurant for update;if not found then raise exception 'Employee not found';end if;
  if method is null or length(btrim(coalesce(p_payload->>'reference','')))<3 then raise exception 'Payment method and reference required';end if;
  if p_action='staff_advance'and exists(select 1 from public.restaurant_employee_salary_closings where employee_id=eid and period_month=month and owner_recalled_at is null)then raise exception 'Choose an unapproved salary month for advance';end if;
  if p_action='salary_payment'and not exists(select 1 from public.restaurant_employee_salary_closings where employee_id=eid and period_month=month and owner_recalled_at is null)then raise exception 'Salary calculation must be approved before payment';end if;
  insert into public.restaurant_employee_payments(id,restaurant_id,employee_id,payment_date,period_month,payment_type,amount,payment_method,reference,notes,created_by)
  values(p_request,p_restaurant,eid,day,month,case when p_action='staff_advance'then 'Advance'else 'Salary'end,amount,method,p_payload->>'reference','Owner Professional recorded actual payment',auth.uid());
  id:=p_request;
 elsif p_action='settlement_review'then
  select to_jsonb(s)into before_value from public.restaurant_settlements s where s.id=id and restaurant_id=p_restaurant for share;if not found then raise exception 'Settlement not found';end if;
  amount:=private.owner_ops_amount(p_payload,'amount',true);expected:=(before_value->>'net_payable')::numeric;
  if amount<>expected and length(btrim(coalesce(p_payload->>'mismatchNote','')))<8 then raise exception 'Explain settlement difference';end if;
  insert into private.owner_settlement_reviews(settlement_id,restaurant_id,expected_net,received_amount,review_date,reference,note,matched,reviewed_by)
  values(id,p_restaurant,expected,amount,day,btrim(p_payload->>'reference'),coalesce(p_payload->>'mismatchNote',''),amount=expected,auth.uid())
  on conflict(settlement_id)do update set expected_net=excluded.expected_net,received_amount=excluded.received_amount,review_date=excluded.review_date,reference=excluded.reference,note=excluded.note,matched=excluded.matched,reviewed_by=excluded.reviewed_by,updated_at=now();
 elsif p_action='cash_close'then
  if not coalesce((p_payload->>'reviewed')in('on','true'),false)then raise exception 'Review confirmation required';end if;
  if exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=day)
   or exists(select 1 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=day and c.locked)then raise exception 'Legacy day closing is locked. Its immutable source must be reviewed before creating another closing.';end if;
  perform private.owner_ops_assert_open_day(p_property,day);
  if exists(select 1 from public.bite_folio_entries where property_id=p_property and status='pending'and kind in('payment','advance','deposit_hold','refund','deposit_return')and private.owner_ops_business_day(created_at)=day)then raise exception 'Confirm or resolve pending receipts before closing';end if;
  select coalesce(jsonb_agg(to_jsonb(l)order by l.id),'[]'),md5(coalesce(string_agg(to_jsonb(l)::text,'|'order by l.id),'')),coalesce(sum(case when l.method='cash'and not l.deposit_applied and l.direction='in'then l.amount_paise when l.method='cash'and not l.deposit_applied and l.direction='out'then -l.amount_paise else 0 end),0)/100
  into entries,source_hash,delta from private.owner_ops_ledger(p_property,day,day)l;
  if source_hash is distinct from p_payload->>'sourceHash'then raise exception 'Source records changed; reopen closing review';end if;
  amount:=private.owner_ops_amount(p_payload,'opening',true);n:=(p_payload->>'countedPaise')::numeric/100;expected:=amount+delta;
  if n is null or n<0 or n<>round(n,2)or expected is distinct from(p_payload->>'expectedPaise')::numeric/100 then raise exception 'Closing calculation changed';end if;
  if n<>expected and length(notes)<8 then raise exception 'Explain cash variance in at least 8 characters';end if;
  insert into private.owner_cash_closings(property_id,day,opening_cash,counted_cash,expected_cash,difference,note,source_hash,snapshot,created_by)values(p_property,day,amount,n,expected,n-expected,notes,source_hash,entries,auth.uid())returning owner_cash_closings.id into id;
 elsif p_action='cash_reopen'then
  if private.bite_property_role(p_property)<>'owner'or length(notes)<8 then raise exception 'Only owner can reopen with a clear reason'using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended('owner_ops_cash:'||p_property::text,0));
  select to_jsonb(c)into before_value from private.owner_cash_closings c where c.id=id and c.property_id=p_property and c.locked for update;
  if not found then raise exception 'Current locked closing not found; refresh history';end if;
  update private.owner_cash_closings set locked=false,reopened_at=now(),reopened_by=auth.uid(),reopen_reason=notes where owner_cash_closings.id=id;
  insert into private.owner_cash_reopen_events(closing_id,property_id,reason,request_id,actor_id)values(id,p_property,notes,p_request,auth.uid());
 elsif p_action='report_preset'then
  if length(btrim(p_payload->>'name'))not between 1 and 80 or p_payload->>'kind'not in('sales','collections','payments','stock','team')then raise exception 'Valid report filter name and type required';end if;
  insert into private.owner_report_presets(property_id,actor_id,name,filters)values(p_property,auth.uid(),btrim(p_payload->>'name'),jsonb_build_object('kind',p_payload->>'kind','period',p_payload->'period','query',left(coalesce(p_payload->>'query',''),200)))returning owner_report_presets.id into id;
 end if;
 result:=jsonb_build_object('id',id)||result;
 insert into private.owner_operation_requests(request_id,property_id,restaurant_id,actor_id,action,payload,result)values(p_request,p_property,p_restaurant,auth.uid(),p_action,p_payload,result);
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail)
 values(auth.uid(),'owner_pro_'||p_action,id,jsonb_build_object('table','owner_operations','property_id',p_property,'restaurant_id',p_restaurant,'request_id',p_request,'role',private.bite_property_role(p_property),'before',before_value,'after',coalesce(after_value,result)||jsonb_build_object('restaurant_id',p_restaurant),'reason',notes));
 return result;
end$$;
revoke all on function public.owner_operations_command(uuid,uuid,text,jsonb,uuid) from public,anon;
grant execute on function public.owner_operations_command(uuid,uuid,text,jsonb,uuid)to authenticated;
create or replace function public.owner_operations_workspace(p_property uuid,p_restaurant uuid,p_from date,p_to date,p_cash_day date default null,p_attendance_day date default null,p_month date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rights jsonb;out jsonb;v jsonb;entries jsonb;hash text;opening numeric:=0;previous_day date;d date:=coalesce(p_cash_day,private.owner_ops_business_day(now()));m date:=coalesce(p_month,(date_trunc('month',now())-interval'1 month')::date);
begin
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Choose up to 367 report days';end if;
 if m<>date_trunc('month',m)::date then raise exception 'Choose salary month';end if;
 out:=jsonb_build_object('version',1,'rights',rights,'businessDayCutoff','11:00 Asia/Kolkata','basis','Final hotel invoices plus standalone POS/verified online orders, each once. Collections use canonical cashbook and hotel receipts; provider settlement evidence remains separate. Explicit accounting DATE fields retain their selected day.');
 if(rights->>'finance')::boolean then
  select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'day',l.day,'kind',l.kind,'source',l.source,'amountPaise',l.amount_paise,'method',l.method,'ref',l.ref,'description',l.description,'direction',l.direction,'depositApplied',l.deposit_applied,'customerId',l.customer_id)order by l.day desc,l.id),'[]')into entries
  from private.owner_ops_ledger(p_property,least(p_from,d),greatest(p_to,d))l;
  if jsonb_array_length(entries)>25000 then raise exception 'More than 25000 accounting records. Choose a shorter range; totals are not truncated.';end if;
  out:=out||jsonb_build_object('ledger',entries,'sales','[]'::jsonb,'depositHeldPaise',coalesce((select sum(case e.kind when 'deposit_hold'then e.amount when 'deposit_return'then -e.amount when 'deposit_apply'then -e.amount else 0 end)*100 from public.bite_folio_entries e where e.property_id=p_property and e.status='confirmed'and private.owner_ops_business_day(e.created_at)<=p_to),0));
  select counted_cash,day into opening,previous_day from private.owner_cash_closings where property_id=p_property and day<d and locked order by day desc limit 1;
  if previous_day is null then opening:=0;else
   select opening+coalesce(sum(case when l.method='cash'and not l.deposit_applied and l.direction='in'then l.amount_paise when l.method='cash'and not l.deposit_applied and l.direction='out'then -l.amount_paise else 0 end),0)/100 into opening from private.owner_ops_ledger(p_property,previous_day+1,d-1)l;
  end if;
  if exists(select 1 from private.owner_cash_closings where property_id=p_property and day=d and locked)then select opening_cash into opening from private.owner_cash_closings where property_id=p_property and day=d and locked;end if;
  select md5(coalesce(string_agg(to_jsonb(l)::text,'|'order by l.id),''))into hash from private.owner_ops_ledger(p_property,d,d)l;
  out:=out||jsonb_build_object('cashSnapshots',jsonb_build_object(d::text,jsonb_build_object('openingPaise',round(opening*100),'sourceHash',hash,'openingSource',case when previous_day is null then 'Owner input required'else 'Previous counted closing plus recorded movements'end)),
  'cashClosings',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'day',c.day,'countedPaise',round(c.counted_cash*100),'expectedPaise',round(c.expected_cash*100),'variancePaise',round(c.difference*100),'note',c.note,'status',case when c.locked then 'closed'else 'reopened'end,'reopenReason',c.reopen_reason,'savedAt',c.created_at,'entryIds',coalesce((select jsonb_agg(x->>'id')from jsonb_array_elements(c.snapshot)x),'[]'))order by c.day desc,c.created_at desc)from private.owner_cash_closings c where c.property_id=p_property and c.day between p_from-366 and p_to),'[]'));
  out:=out||jsonb_build_object('legacyCashLocks',coalesce((select jsonb_agg(x)from(
   select c.id,c.close_date as day,'Restaurant cashbook'::text as source,round(c.expected_cash*100)as "expectedPaise",round(c.counted_cash*100)as "countedPaise"
   from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=d
   union all select c.id,c.shift_date,'Property shift',round(c.expected_cash*100),round(c.counted_cash*100)from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=d and c.locked
  )x),'[]'));
  with bills as(
   select b.id,b.bill_date as day,b.title,b.category,b.amount,b.workspace,b.supplier_id,b.note,b.updated_at,
   coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'day',a.payment_date,'amountPaise',round(a.amount*100),'method',case a.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(a.method)end,'reference',a.reference)order by a.payment_date,a.created_at)from private.owner_expense_allocations a where a.bill_id=b.id),'[]')payments
   from private.owner_expense_bills b where b.property_id=p_property
   union all
   select e.id,e.expense_date,e.title,e.category,e.amount,'restaurant',null::uuid,coalesce(e.description,''),e.updated_at,
   jsonb_build_array(jsonb_build_object('id',e.id,'day',e.expense_date,'amountPaise',round(e.amount*100),'method',case e.payment_method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.payment_method)end,'reference',e.id))
   from public.restaurant_expenses e where e.restaurant_id=p_restaurant and not e.is_demo and not exists(select 1 from private.owner_expense_allocations a where a.restaurant_expense_id=e.id)
   union all
   select e.id,e.expense_date,e.description,'Other',e.amount,'hotel',null::uuid,'',e.created_at,
   jsonb_build_array(jsonb_build_object('id',e.id,'day',e.expense_date,'amountPaise',round(e.amount*100),'method',case e.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.method)end,'reference',e.id))
   from public.bite_property_expenses e where e.property_id=p_property and not exists(select 1 from private.owner_expense_allocations a where a.property_expense_id=e.id)
  )select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'day',b.day,'title',b.title,'category',b.category,'amountPaise',round(b.amount*100),'workspace',b.workspace,'supplierId',b.supplier_id,'note',b.note,'updatedAt',b.updated_at,'payments',b.payments,'history','[]'::jsonb,
   'receipt',coalesce((select jsonb_build_object('path',a.path,'name',a.name,'type',a.mime_type,'bucket',a.bucket)from private.owner_expense_attachments a where a.expense_id=b.id and a.property_id=p_property),
   (select jsonb_build_object('path',e.bill_path,'name','Original expense receipt','type','image','bucket','bite-private')from public.restaurant_expenses e where e.id=b.id and e.bill_path is not null)))order by b.day desc,b.id),'[]')into v from bills b;
  out:=out||jsonb_build_object('expenses',v,'presets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name)||filters order by created_at desc)from private.owner_report_presets where property_id=p_property and actor_id=auth.uid()),'[]'));
 end if;
 if(rights->>'inventory')::boolean then
  out:=out||jsonb_build_object('suppliers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'category',s.owner_category,'contact',coalesce(s.phone,''),'note',coalesce(s.notes,''),'openingPaise',0,'active',true)order by s.name)from public.restaurant_suppliers s where s.restaurant_id=p_restaurant),'[]'));
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'category',i.category,'unit',i.unit,'min',i.reorder_level,'ratePaise',round(i.owner_unit_cost*100),'active',i.is_active,
  'quantity',private.owner_ops_stock_quantity(i.id),'broughtForward',coalesce((select sum(case when s.movement_type in('opening','purchase','adjustment_in')then s.quantity else -s.quantity end)from public.restaurant_stock_movements s where s.inventory_item_id=i.id and s.movement_date<p_from),0),
  'movements',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'day',s.movement_date,'kind',case when exists(select 1 from private.owner_recipe_use_movements u where u.movement_id=s.id)then 'recipe'else s.movement_type end,
  'quantity',case when s.movement_type in('opening','purchase','adjustment_in')then s.quantity else -s.quantity end,'description',coalesce(s.notes,s.movement_type),'ref',coalesce(s.reference,s.id::text))order by s.movement_date,s.created_at,s.id)from public.restaurant_stock_movements s where s.inventory_item_id=i.id and s.movement_date between p_from and p_to),'[]'))order by i.name),'[]')into v
  from public.restaurant_inventory_items i where i.restaurant_id=p_restaurant;
  out:=out||jsonb_build_object('stock',v);
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'day',p.purchase_date,'supplierId',p.supplier_id,'reference',coalesce(p.invoice_number,p.id::text),'note',coalesce(p.notes,''),'updatedAt',p.updated_at,'status',case when p.owner_cancelled_at is not null then 'cancelled'else 'ordered'end,'totalPaise',round(p.total_amount*100),'receivingMode',p.owner_receiving_mode,
   'lines',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'stockId',l.inventory_item_id,'name',l.item_name,'unit',l.unit,'quantity',l.quantity,'ratePaise',round(l.unit_cost*100),'received',case when p.owner_receiving_mode='legacy'then l.quantity else coalesce((select sum(quantity)from private.owner_purchase_receipt_lines where purchase_item_id=l.id),0)end)order by l.created_at,l.id)from public.restaurant_purchase_items l where l.purchase_id=p.id),'[]'),
   'receives',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'day',r.receipt_date,'note',r.note,'items',(select jsonb_agg(jsonb_build_object('stockId',l.inventory_item_id,'quantity',l.quantity))from private.owner_purchase_receipt_lines l where l.receipt_id=r.id))order by r.receipt_date)from private.owner_purchase_receipts r where r.purchase_id=p.id),'[]')||
    coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'day',s.movement_date,'note','Legacy automatic receipt retained','items',jsonb_build_array(jsonb_build_object('stockId',s.inventory_item_id,'quantity',s.quantity)))order by s.created_at)from public.restaurant_stock_movements s join public.restaurant_purchase_items l on l.id=s.purchase_item_id where l.purchase_id=p.id),'[]'),
   'payments',case when p.paid_amount>0 then jsonb_build_array(jsonb_build_object('id',p.id,'day',p.purchase_date,'amountPaise',round(p.paid_amount*100),'method',lower(p.payment_method),'reference','Initial purchase payment'))else '[]'::jsonb end||
    coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'day',s.payment_date,'amountPaise',round(s.amount*100),'method',case s.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(s.method)end,'reference',s.reference)order by s.payment_date,s.created_at)from public.restaurant_supplier_payments s where s.purchase_id=p.id),'[]'))order by p.purchase_date desc,p.id),'[]')into v
  from public.restaurant_purchases p where p.restaurant_id=p_restaurant;
  out:=out||jsonb_build_object('purchases',v);
  with pays as(
   select s.id,s.payment_date as day,s.purchase_id bill_id,p.supplier_id,s.amount,s.method,s.reference from public.restaurant_supplier_payments s join public.restaurant_purchases p on p.id=s.purchase_id where s.restaurant_id=p_restaurant
   union all select p.id,p.purchase_date,p.id,p.supplier_id,p.paid_amount,p.payment_method,'Initial purchase payment'from public.restaurant_purchases p where p.restaurant_id=p_restaurant and p.paid_amount>0
   union all select a.id,a.payment_date,b.id,b.supplier_id,a.amount,a.method,a.reference from private.owner_expense_allocations a join private.owner_expense_bills b on b.id=a.bill_id where b.property_id=p_property and b.supplier_id is not null
  )select coalesce(jsonb_agg(jsonb_build_object('id',id,'day',day,'billId',bill_id,'supplierId',supplier_id,'amountPaise',round(amount*100),'method',case method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(method)end,'reference',reference)order by day,id),'[]')into v from pays;
  out:=out||jsonb_build_object('supplierPayments',v,
   'recipes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'menuId',menu_item_id,'servings',servings,'ingredients',ingredients,'note',note,'version',version)order by name)from private.owner_recipes where restaurant_id=p_restaurant),'[]'),
   'recipeUses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'sourceId',source_id,'day',day,'needs',needs,'status',status,'note',note,'items',recipe_snapshot)order by day desc,created_at desc)from private.owner_recipe_uses where restaurant_id=p_restaurant and(day between p_from and p_to or status='blocked')),'[]'),
   'wastes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'stockId',item_id,'quantity',before_quantity-after_quantity,'day',day,'reason',reason,'note',note,'costPaise',round((before_quantity-after_quantity)*unit_cost*100))order by day desc)from private.owner_stock_reviews where restaurant_id=p_restaurant and kind='waste'and day between p_from and p_to),'[]'),
   'menu',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name)order by name)from public.menu_items where restaurant_id=p_restaurant),'[]'));
 end if;
 if(rights->>'customers')::boolean then
  out:=out||jsonb_build_object('customers',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.full_name,'note',coalesce(c.notes,''),'status',lower(c.status),'balancePaise',round(coalesce(b.balance,0)*100),'openingPaise',0,'openingDay',p_from)order by c.full_name)from public.restaurant_customers c left join public.restaurant_customer_balances b on b.customer_id=c.id and b.restaurant_id=c.restaurant_id where c.restaurant_id=p_restaurant),'[]'));
  select coalesce(jsonb_agg(jsonb_build_object('id',l.entry_id,'customerId',l.customer_id,'day',case when l.source_type='pos_order'then(select private.owner_ops_business_day(o.order_date)from public.orders o where o.id=l.source_id)else l.entry_date end,'ref',coalesce(l.reference,l.source_id::text),'description',l.description,'debit',case when l.entry_type='debit'then round(l.amount*100)else 0 end,'credit',case when l.entry_type='credit'then round(l.amount*100)else 0 end,'source',l.source_type,'method',l.payment_method)order by l.entry_date,l.created_at,l.entry_id),'[]')into v from public.restaurant_customer_ledger l where l.restaurant_id=p_restaurant;
  if jsonb_array_length(v)>25000 then raise exception 'Customer statement exceeds 25000 records. A paged statement is required; no balance is truncated.';end if;
  out:=out||jsonb_build_object('customerLedger',v);
 end if;
 if(rights->>'staff')::boolean then
  out:=out||jsonb_build_object('staff',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name,'role',coalesce(e.position,'Other'),'joined',e.joining_date,'salaryPaise',case when(rights->>'payroll')::boolean then round(e.salary_amount*100)else null end,'salaryPeriod',e.salary_period,'active',e.status='Active','note',coalesce(e.notes,''))order by e.full_name)from public.restaurant_employees e where e.restaurant_id=p_restaurant),'[]'),
   'leaves',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'staffId',l.employee_id,'from',l.start_date,'to',l.end_date,'type',l.leave_type,'reason',l.reason,'status',case when l.owner_cancelled_at is not null then 'Cancelled'when l.status='Rejected'then 'Declined'else l.status end,'reviewNote',l.owner_review_note,'updatedAt',l.updated_at)order by l.start_date desc)from public.restaurant_employee_leaves l where l.restaurant_id=p_restaurant),'[]'));
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'staffId',a.employee_id,'day',a.attendance_date,'status',replace(a.status,'Half Day','Half-day'),'inTime',to_char(a.check_in,'HH24:MI'),'outTime',to_char(a.check_out,'HH24:MI'),'note',coalesce(a.notes,''),'updatedAt',a.updated_at,
   'changes',coalesce((select jsonb_agg(jsonb_build_object('at',h.created_at,'before',coalesce(h.before_value->>'status','Not marked'),'after',h.after_value->>'status','reason',h.reason)order by h.created_at)from private.owner_attendance_history h where h.attendance_id=a.id),'[]'))order by a.attendance_date desc,a.id),'[]')into v
   from public.restaurant_employee_attendance a where a.restaurant_id=p_restaurant and(a.attendance_date between p_from and p_to or a.attendance_date=coalesce(p_attendance_day,current_date)or a.attendance_date>=m and a.attendance_date<(m+interval'1 month')::date);
  out:=out||jsonb_build_object('attendance',v);
 end if;
 if(rights->>'payroll')::boolean then
  out:=out||jsonb_build_object('advances',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'staffId',p.employee_id,'month',to_char(p.period_month,'YYYY-MM'),'day',p.payment_date,'amountPaise',round(p.amount*100),'method',lower(p.payment_method),'reference',coalesce(p.reference,p.id::text))order by p.payment_date)from public.restaurant_employee_payments p where p.restaurant_id=p_restaurant and p.payment_type='Advance'),'[]'));
  with months as(select d.month,d.id,d.status from private.owner_payroll_drafts d where d.restaurant_id=p_restaurant and d.month=m union all select m,(select c.id from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant and c.period_month=m and c.owner_recalled_at is null order by c.id limit 1),'approved'where not exists(select 1 from private.owner_payroll_drafts d where d.restaurant_id=p_restaurant and d.month=m)and exists(select 1 from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant and c.period_month=m and c.owner_recalled_at is null))
  select coalesce(jsonb_agg(jsonb_build_object('id',mo.id,'month',to_char(mo.month,'YYYY-MM'),'status',mo.status,
   'lines',coalesce((select jsonb_agg(jsonb_build_object('staffId',l.employee_id,'earnedPaise',round(l.earned*100),'bonusPaise',round(l.bonus*100),'deductionPaise',round(l.deduction*100),'advancePaise',round(l.advance*100),'note',l.note,'reviewed',l.reviewed)order by l.employee_id)from private.owner_payroll_draft_lines l where l.draft_id=mo.id),
    (select jsonb_agg(jsonb_build_object('staffId',c.employee_id,'earnedPaise',round(c.approved_gross*100),'bonusPaise',round(c.approved_bonus*100),'deductionPaise',round(c.approved_deduction*100),'advancePaise',round(c.advance_applied*100),'note',c.note,'reviewed',true)order by c.employee_id)from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant and c.period_month=mo.month and c.owner_recalled_at is null),'[]'),
   'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'staffId',p.employee_id,'day',p.payment_date,'amountPaise',round(p.amount*100),'method',case p.payment_method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(p.payment_method)end,'reference',coalesce(p.reference,p.id::text))order by p.payment_date,p.created_at)from public.restaurant_employee_payments p where p.restaurant_id=p_restaurant and p.period_month=mo.month and p.payment_type in('Salary','Bonus')),'[]'))),'[]')into v from months mo;
  out:=out||jsonb_build_object('payrolls',v);
 end if;
 if(rights->>'settlements')::boolean then
  out:=out||jsonb_build_object('settlements',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'day',s.period_end,'grossPaise',round(s.gross_order_value*100),'feePaise',round((s.gross_order_value-s.refunds_actual-s.net_payable)*100),'refundPaise',round(s.refunds_actual*100),'netPaise',round(s.net_payable*100),'receiptRefs',jsonb_build_array(coalesce(s.provider_reference,s.id::text)),'status',case when r.matched then 'Matched'else 'Pending'end,'providerStatus',s.status,'reference',coalesce(r.reference,''),'matchedDay',r.review_date,'receivedPaise',case when r.received_amount is null then null else round(r.received_amount*100)end,'mismatchNote',coalesce(r.note,''),'note','Provider status: '||s.status||'. Owner review does not transfer funds.')order by s.period_end desc)from public.restaurant_settlements s left join private.owner_settlement_reviews r on r.settlement_id=s.id where s.restaurant_id=p_restaurant and s.period_end between p_from and p_to),'[]'));
 end if;
 return out;
end$$;
revoke all on function public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)from public,anon;
grant execute on function public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)to authenticated;

-- Recover a confirmed-but-lost response without exposing request payload/results.
-- Only the original actor in the exact current property/outlet/action may confirm it.
create function public.owner_operations_request_status(p_property uuid,p_restaurant uuid,p_action text,p_request uuid)
returns boolean language plpgsql stable security definer set search_path=''as $$begin
 perform private.owner_ops_access(p_property,p_restaurant);
 return exists(select 1 from private.owner_operation_requests r where r.request_id=p_request and r.property_id=p_property
  and r.restaurant_id is not distinct from p_restaurant and r.actor_id=auth.uid()and r.action=p_action);
end$$;
revoke all on function public.owner_operations_request_status(uuid,uuid,text,uuid)from public,anon;
grant execute on function public.owner_operations_request_status(uuid,uuid,text,uuid)to authenticated;

CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_employee_attendance FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('staff_entry');
CREATE TRIGGER restaurant_employee_attendance_tenant_guard BEFORE INSERT OR UPDATE ON restaurant_employee_attendance FOR EACH ROW EXECUTE FUNCTION guard_employee_record_tenant();
CREATE TRIGGER restaurant_employee_attendance_updated_at BEFORE UPDATE ON restaurant_employee_attendance FOR EACH ROW EXECUTE FUNCTION set_employee_record_updated_at();
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_employee_leaves FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('staff_entry');
CREATE TRIGGER restaurant_employee_leaves_tenant_guard BEFORE INSERT OR UPDATE ON restaurant_employee_leaves FOR EACH ROW EXECUTE FUNCTION guard_employee_record_tenant();
CREATE TRIGGER restaurant_employee_leaves_updated_at BEFORE UPDATE ON restaurant_employee_leaves FOR EACH ROW EXECUTE FUNCTION set_employee_record_updated_at();
CREATE TRIGGER bite_property_operation_audit AFTER INSERT OR DELETE OR UPDATE ON restaurant_inventory_items FOR EACH ROW EXECUTE FUNCTION bite_audit_control_change();
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_inventory_items FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('stock_entry');
CREATE TRIGGER restaurant_inventory_items_guard_identity BEFORE UPDATE ON restaurant_inventory_items FOR EACH ROW EXECUTE FUNCTION guard_inventory_item_identity();
CREATE TRIGGER restaurant_inventory_items_updated_at BEFORE UPDATE ON restaurant_inventory_items FOR EACH ROW EXECUTE FUNCTION set_inventory_item_updated_at();
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_purchase_items FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('stock_entry');
CREATE TRIGGER restaurant_purchase_items_inventory_guard BEFORE INSERT OR UPDATE ON restaurant_purchase_items FOR EACH ROW EXECUTE FUNCTION guard_purchase_item_inventory_link();
CREATE TRIGGER restaurant_purchase_items_post_stock AFTER INSERT OR UPDATE OF inventory_item_id ON restaurant_purchase_items FOR EACH ROW EXECUTE FUNCTION record_purchase_item_stock_movement();
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_stock_movements FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('stock_entry');
CREATE TRIGGER restaurant_stock_movements_guard BEFORE INSERT ON restaurant_stock_movements FOR EACH ROW EXECUTE FUNCTION guard_restaurant_stock_movement();
CREATE TRIGGER zz_owner_a12_salary_payment_cap BEFORE INSERT ON restaurant_employee_payments FOR EACH ROW EXECUTE FUNCTION guard_closed_employee_salary_payment();
CREATE TRIGGER restaurant_order_payments_guard BEFORE INSERT ON restaurant_order_payments FOR EACH ROW EXECUTE FUNCTION guard_restaurant_order_payment();
CREATE TRIGGER restaurant_order_refunds_guard BEFORE INSERT ON restaurant_order_refunds FOR EACH ROW EXECUTE FUNCTION guard_restaurant_order_refund();
CREATE TRIGGER restaurant_purchases_stock_guard BEFORE DELETE OR UPDATE ON restaurant_purchases FOR EACH ROW EXECUTE FUNCTION guard_purchase_with_stock_postings();
-- BITE Owner: reviewed, append-only release of legacy cash locks.
-- This migration does not delete, unlock, or overwrite either legacy snapshot.
-- A new versioned owner_cash_closings row is required for every subsequent close.
-- All source guards retain their original authorization, date and online-order rules.

create table private.owner_legacy_cash_reopens(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.bite_properties(id),
 day date not null,
 request_id uuid not null unique,
 actor_id uuid not null references auth.users(id),
 reason text not null check(length(btrim(reason)) between 8 and 2000),
 source_hash text not null,
 sources jsonb not null check(jsonb_typeof(sources)='array' and jsonb_array_length(sources)>0),
 created_at timestamptz not null default now(),
 unique(property_id,day)
);
create table private.owner_legacy_cash_reopen_sources(
 reopen_id uuid not null references private.owner_legacy_cash_reopens(id),
 source_kind text not null check(source_kind in('restaurant','property')),
 source_id uuid not null,
 restaurant_id uuid references public.restaurants(id),
 snapshot jsonb not null,
 primary key(source_kind,source_id)
);
alter table private.owner_legacy_cash_reopens enable row level security;
alter table private.owner_legacy_cash_reopen_sources enable row level security;
revoke all on private.owner_legacy_cash_reopens,private.owner_legacy_cash_reopen_sources from public,anon,authenticated;
alter table private.owner_cash_closings add column legacy_reopen_id uuid references private.owner_legacy_cash_reopens(id);
alter table private.owner_cash_closings add column closing_version integer;
with numbered as(select id,row_number()over(partition by property_id,day order by created_at,id)::integer n from private.owner_cash_closings)
update private.owner_cash_closings c set closing_version=n.n from numbered n where n.id=c.id;
alter table private.owner_cash_closings alter column closing_version set not null;
alter table private.owner_cash_closings add constraint owner_cash_closing_version_positive check(closing_version>0);
create unique index owner_cash_closing_version on private.owner_cash_closings(property_id,day,closing_version);

create function private.owner_legacy_cash_unreleased(p_kind text,p_id uuid)returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from private.owner_legacy_cash_reopen_sources s where s.source_kind=p_kind and s.source_id=p_id)
$$;
-- Boolean-only private-schema helper: invoker legacy guards keep their original
-- table RLS/ACL. This never returns another tenant's snapshot or amounts.
create function private.owner_legacy_cash_lock_active(p_kind text,p_id uuid)returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from private.owner_legacy_cash_reopen_sources s where s.source_kind=p_kind and s.source_id=p_id)
 or exists(select 1 from private.owner_legacy_cash_reopen_sources s
 join private.owner_legacy_cash_reopens r on r.id=s.reopen_id
 join private.owner_cash_closings c on c.property_id=r.property_id and c.day=r.day and c.locked
 where s.source_kind=p_kind and s.source_id=p_id)
$$;
revoke all on function private.owner_legacy_cash_unreleased(text,uuid),private.owner_legacy_cash_lock_active(text,uuid) from public,anon;
grant execute on function private.owner_legacy_cash_lock_active(text,uuid) to authenticated,service_role;

create function private.owner_legacy_cash_sources(p_property uuid,p_day date)returns jsonb
language sql stable security definer set search_path='' set timezone='UTC' as $$
 select coalesce(jsonb_agg(x.value order by x.kind,x.id),'[]')from(
 select 'restaurant'::text kind,c.id,jsonb_build_object('id',c.id,'kind','restaurant','restaurantId',c.restaurant_id,
 'day',c.close_date,'source','Restaurant cashbook','expectedPaise',round(c.expected_cash*100),
 'countedPaise',round(c.counted_cash*100),'snapshot',to_jsonb(c)) value
 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id
 where o.property_id=p_property and c.close_date=p_day and private.owner_legacy_cash_unreleased('restaurant',c.id)
 union all
 select 'property',c.id,jsonb_build_object('id',c.id,'kind','property','restaurantId',null,
 'day',c.shift_date,'source','Property shift','expectedPaise',round(coalesce((c.lock_review->>'expected_cash')::numeric,c.expected_cash)*100),
 'countedPaise',round(coalesce((c.lock_review->>'counted_cash')::numeric,c.counted_cash)*100),'snapshot',to_jsonb(c))
 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=p_day and c.locked
 and private.owner_legacy_cash_unreleased('property',c.id)
 )x
$$;
create function private.owner_legacy_cash_can_reopen(p_property uuid,p_sources jsonb)returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.is_platform_admin()
 and private.bite_property_role(p_property)='owner'
 and private.bite_can(p_property,'reporting') and private.bite_staff_can(p_property,'close_day')
 and not exists(select 1 from public.bite_property_outlets o where o.property_id=p_property
 and (exists(select 1 from jsonb_array_elements(p_sources)s where s->>'kind'='property')
 or exists(select 1 from jsonb_array_elements(p_sources)s where s->>'restaurantId'=o.restaurant_id::text))
 and not public.has_restaurant_role(o.restaurant_id,array['owner']))
$$;
revoke all on function private.owner_legacy_cash_sources(uuid,date),private.owner_legacy_cash_can_reopen(uuid,jsonb) from public,anon,authenticated;

-- A single lock order for source edits, reopen and reclose: affected property
-- rows first, then outlet/day keys (sorted), then property cash keys (sorted).
-- Callers take the property rows before invoking this advisory-lock helper.
-- No GUC authorizes a write.
create function private.owner_cash_lock_days(p_properties uuid[],p_restaurants uuid[],p_days date[])returns void
language plpgsql security definer set search_path='' as $$declare k bigint;begin
 for k in select distinct hashtextextended('bite.cashbook.day.v1|'||r.id::text||'|'||d.day::text,0)
 from(select unnest(coalesce(p_restaurants,'{}'))id union select restaurant_id from public.bite_property_outlets where property_id=any(coalesce(p_properties,'{}')))r
 cross join unnest(coalesce(p_days,'{}'))d(day)where r.id is not null and d.day is not null order by 1
 loop perform pg_advisory_xact_lock(k);end loop;
 for k in select distinct hashtextextended('owner_ops_cash:'||p.id::text,0)from unnest(coalesce(p_properties,'{}'))p(id)where p.id is not null order by 1
 loop perform pg_advisory_xact_lock(k);end loop;
end$$;
revoke all on function private.owner_cash_lock_days(uuid[],uuid[],date[])from public,anon,authenticated;

create or replace function private.owner_ops_assert_open_day(p_property uuid,p_day date)returns void
language plpgsql security definer set search_path='' as $$begin
 perform private.owner_cash_lock_days(array[p_property],'{}',array[p_day]);
 if exists(select 1 from private.owner_cash_closings where property_id=p_property and day=p_day and locked)
 then raise exception 'This business day is locked. Reopen its reviewed closing before changing source records.'using errcode='23514';end if;
end$$;
revoke all on function private.owner_ops_assert_open_day(uuid,date)from public,anon,authenticated;

-- Runs before the existing source guards. It establishes the common lock order
-- and enforces active locks even if a legacy reset session flag was supplied.
-- Timestamp legacy guards retain their calendar day; modern cash guards retain
-- their 11:00 Asia/Kolkata financial bucket. Provider order activation is exempt.
create function private.owner_cash_source_lock_guard()returns trigger
language plpgsql security definer set search_path='' as $$
declare j jsonb;rows jsonb:='[]';rids uuid[]:='{}';pids uuid[]:='{}';days date[]:='{}';rid uuid;pid uuid;d date;financial_day date;prop uuid;
begin
 if TG_TABLE_NAME not in('orders','restaurant_expenses','restaurant_purchases','restaurant_cashbook_manual_entries',
 'restaurant_order_payments','restaurant_order_refunds','restaurant_employee_payments','restaurant_customer_ledger_entries',
 'restaurant_supplier_payments','bite_folio_entries','bite_property_expenses','bite_daily_book_entries')then raise exception 'Unsupported cash source trigger';end if;
 if TG_OP<>'INSERT'then rows:=rows||jsonb_build_array(to_jsonb(old));end if;
 if TG_OP<>'DELETE'then rows:=rows||jsonb_build_array(to_jsonb(new));end if;
 for j in select value from jsonb_array_elements(rows)loop
  if TG_TABLE_NAME='orders'and coalesce(j->>'channel','')not like 'POS - %'then continue;end if;
  rid:=nullif(j->>'restaurant_id','')::uuid;pid:=nullif(j->>'property_id','')::uuid;
  d:=case when TG_ARGV[0]in('order_date','created_at')then((j->>TG_ARGV[0])::timestamptz at time zone 'Asia/Kolkata')::date else(j->>TG_ARGV[0])::date end;
  financial_day:=case when TG_ARGV[0]in('created_at','order_date')then private.owner_ops_business_day((j->>TG_ARGV[0])::timestamptz)else d end;
  if d is null then raise exception 'Cash source date required';end if;
  if rid is not null then rids:=array_append(rids,rid);pids:=pids||array(select property_id from public.bite_property_outlets where restaurant_id=rid);end if;
  if pid is not null then pids:=array_append(pids,pid);end if;days:=days||array[d,financial_day];
 end loop;
 -- Existing staff guards and commands take the property row too. Take it first
 -- for every source so a cashier cannot invert closing's row/day lock order.
 for prop in select distinct unnest(pids)order by 1 loop perform 1 from public.bite_properties where id=prop for update;end loop;
 perform private.owner_cash_lock_days(pids,rids,days);
 for j in select value from jsonb_array_elements(rows)loop
  if TG_TABLE_NAME='orders'and coalesce(j->>'channel','')not like 'POS - %'then continue;end if;
  rid:=nullif(j->>'restaurant_id','')::uuid;pid:=nullif(j->>'property_id','')::uuid;
  d:=case when TG_ARGV[0]in('order_date','created_at')then((j->>TG_ARGV[0])::timestamptz at time zone 'Asia/Kolkata')::date else(j->>TG_ARGV[0])::date end;
  financial_day:=case when TG_ARGV[0]in('created_at','order_date')then private.owner_ops_business_day((j->>TG_ARGV[0])::timestamptz)else d end;
  if rid is not null and exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=rid and c.close_date=d and private.owner_legacy_cash_lock_active('restaurant',c.id))then
   raise exception 'Restaurant cashbook day is locked. Reopen its reviewed closing before changing records.'using errcode='23514';end if;
  for prop in select pid where pid is not null union select property_id from public.bite_property_outlets where restaurant_id=rid loop
   if exists(select 1 from public.bite_property_shift_closings c where c.property_id=prop and c.shift_date=d and c.locked and private.owner_legacy_cash_lock_active('property',c.id))
   or exists(select 1 from private.owner_cash_closings c where c.property_id=prop and c.day=financial_day and c.locked)
   then raise exception 'Property business day is locked. Reopen its reviewed closing before changing records.'using errcode='23514';end if;
  end loop;
 end loop;
 if TG_OP='DELETE'then return old;end if;return new;
end$$;
revoke all on function private.owner_cash_source_lock_guard()from public,anon,authenticated;
do $$declare t text;d text;begin
 for t,d in select * from(values('orders','order_date'),('restaurant_expenses','expense_date'),('restaurant_purchases','purchase_date'),
 ('restaurant_cashbook_manual_entries','entry_date'),('restaurant_order_payments','payment_date'),('restaurant_order_refunds','refund_date'),
 ('restaurant_employee_payments','payment_date'),('restaurant_customer_ledger_entries','entry_date'),('restaurant_supplier_payments','payment_date'),
 ('bite_folio_entries','created_at'),('bite_property_expenses','expense_date'),('bite_daily_book_entries','entry_date'))v(t,d)loop
  if to_regclass('public.'||t)is null then raise exception 'Required canonical source missing: %',t;end if;
  execute format('create trigger aaa_owner_cash_source_lock before insert or update or delete on public.%I for each row execute function private.owner_cash_source_lock_guard(%L)',t,d);
 end loop;
end$$;

create function private.owner_legacy_cash_snapshot_immutable()returns trigger
language plpgsql security definer set search_path='' as $$begin
 if TG_TABLE_NAME='bite_property_shift_closings'and TG_OP='UPDATE'and not coalesce((to_jsonb(old)->>'locked')::boolean,false)and coalesce((to_jsonb(new)->>'locked')::boolean,false)
 and(to_jsonb(new)-array['locked','locked_at','locked_by','lock_review'])=(to_jsonb(old)-array['locked','locked_at','locked_by','lock_review'])
 and private.owner_legacy_cash_unreleased('property',old.id)then return new;end if;
 raise exception 'Legacy closing snapshots are immutable. Use the reviewed reopen and new-version closing protocol.'using errcode='23514';
end$$;
create trigger owner_legacy_cash_snapshot_immutable before update or delete on public.restaurant_cashbook_closings for each row execute function private.owner_legacy_cash_snapshot_immutable();
create trigger owner_legacy_cash_snapshot_immutable before update or delete on public.bite_property_shift_closings for each row execute function private.owner_legacy_cash_snapshot_immutable();
create function private.owner_legacy_cash_audit_immutable()returns trigger language plpgsql set search_path='' as $$begin raise exception 'Cash reopening audit is append-only'using errcode='23514';end$$;
create trigger owner_legacy_cash_audit_immutable before update or delete on private.owner_legacy_cash_reopens for each row execute function private.owner_legacy_cash_audit_immutable();
create trigger owner_legacy_cash_audit_immutable before update or delete on private.owner_legacy_cash_reopen_sources for each row execute function private.owner_legacy_cash_audit_immutable();
revoke all on function private.owner_legacy_cash_snapshot_immutable(),private.owner_legacy_cash_audit_immutable()from public,anon,authenticated;

create function private.owner_legacy_cash_reopen(p_property uuid,p_day date,p_request uuid,p_payload jsonb)returns jsonb
language plpgsql security definer set search_path='' as $$declare sources jsonb;s jsonb;rid uuid;id uuid;hash text;reason text:=btrim(coalesce(p_payload->>'reason',p_payload->>'note',''));begin
 if auth.uid()is null or private.bite_property_role(p_property)<>'owner'or public.is_platform_admin()then raise exception 'Only the active property Owner can reopen legacy cash locks'using errcode='42501';end if;
 if p_day is null or p_day>(now()at time zone 'Asia/Kolkata')::date or p_request is null or length(reason)not between 8 and 2000
 or not coalesce((p_payload->>'reviewed')in('on','true'),false)then raise exception 'Review all source closings and enter a clear reason of at least 8 characters';end if;
 perform private.owner_cash_lock_days(array[p_property],'{}',array[p_day]);
 sources:=private.owner_legacy_cash_sources(p_property,p_day);hash:=md5(sources::text);
 if jsonb_array_length(sources)=0 then raise exception 'No active legacy closing remains; refresh closing history';end if;
 if not private.owner_legacy_cash_can_reopen(p_property,sources)then raise exception 'Property Owner and Owner access to every affected outlet are required'using errcode='42501';end if;
 if hash is distinct from p_payload->>'legacySourceHash'then raise exception 'Legacy closings changed; refresh and review every source again'using errcode='40001';end if;
 if exists(select 1 from private.owner_cash_closings where property_id=p_property and day=p_day and locked)then raise exception 'Reopen the current versioned closing first';end if;
 insert into private.owner_legacy_cash_reopens(property_id,day,request_id,actor_id,reason,source_hash,sources)
 values(p_property,p_day,p_request,auth.uid(),reason,hash,sources)returning owner_legacy_cash_reopens.id into id;
 for s in select value from jsonb_array_elements(sources)loop
  insert into private.owner_legacy_cash_reopen_sources(reopen_id,source_kind,source_id,restaurant_id,snapshot)
  values(id,s->>'kind',(s->>'id')::uuid,nullif(s->>'restaurantId','')::uuid,s->'snapshot');
 end loop;
 return jsonb_build_object('id',id,'day',p_day,'releasedCount',jsonb_array_length(sources),'legacyReopenId',id);
end$$;
revoke all on function private.owner_legacy_cash_reopen(uuid,date,uuid,jsonb)from public,anon,authenticated;

create function private.owner_cash_closing_version_guard()returns trigger
language plpgsql security definer set search_path='' as $$declare release_id uuid;n integer;begin
 perform private.owner_cash_lock_days(array[new.property_id],'{}',array[new.day]);
 select id into release_id from private.owner_legacy_cash_reopens where property_id=new.property_id and day=new.day;
 if new.legacy_reopen_id is distinct from release_id then raise exception 'Closing lineage changed; review the reopened day again'using errcode='40001';end if;
 select coalesce(max(closing_version),0)+1 into n from private.owner_cash_closings where property_id=new.property_id and day=new.day;
 if release_id is not null then n:=greatest(n,2);end if;
 if new.closing_version is not null and new.closing_version<>n then raise exception 'Closing version changed; review again';end if;
 new.closing_version:=n;return new;
end$$;
create trigger owner_cash_closing_version_guard before insert on private.owner_cash_closings for each row execute function private.owner_cash_closing_version_guard();
revoke all on function private.owner_cash_closing_version_guard()from public,anon,authenticated;

-- Patch only verified read consumers. Derived tables preserve aliases, caller
-- RLS and SECURITY INVOKER/DEFINER attributes. No authorization body is replaced.
do $$declare f text;p regprocedure;src text;patched text;begin
 for f in select unnest(array[
 'public.cashbook_guard_source_day()','public.guard_cashbook_manual_entry()','public.guard_cashbook_source_date()',
 'public.guard_employee_payment()','public.guard_restaurant_order_payment()','public.guard_restaurant_order_refund()',
 'public.record_restaurant_khata_receipt(uuid,uuid,numeric,date,text,uuid,text,text,boolean)',
 'public.record_restaurant_supplier_payment(uuid,uuid,numeric,date,text,uuid,text)',
 'public.replace_unpaid_pos_order(uuid,uuid,text,text,text,jsonb,numeric,text,date,text,text,text)',
 'public.void_unpaid_pos_order(uuid,text)',
 'private.bite_guard_combined_restaurant_day()','private.bite_guard_combined_hotel_day()',
 'private.bite_front_desk_command(uuid,text,jsonb,uuid)',
 'private.bite_hotel_account_command_before_staff_permissions(uuid,text,jsonb,uuid)',
 'private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)'])loop
  p:=to_regprocedure(f);
  -- Some deployed outlets predate the optional serialization patch. The new
  -- mandatory source trigger above supplies its locking/checks in either case.
  if p is null and f='public.cashbook_guard_source_day()'then continue;end if;
  if p is null then raise exception 'Required legacy lock consumer missing: %',f;end if;
  src:=pg_get_functiondef(p);patched:=src;
  if src~*'(insert into|update|delete from)[[:space:]]+public\.(restaurant_cashbook_closings|bite_property_shift_closings)'then raise exception 'Unexpected legacy writer in guard: %',f;end if;
  patched:=replace(patched,'public.restaurant_cashbook_closings','(select legacy_cash.* from public.restaurant_cashbook_closings legacy_cash where private.owner_legacy_cash_lock_active(''restaurant'',legacy_cash.id))');
  patched:=replace(patched,'public.bite_property_shift_closings','(select legacy_shift.* from public.bite_property_shift_closings legacy_shift where private.owner_legacy_cash_lock_active(''property'',legacy_shift.id))');
  if patched=src then raise exception 'Legacy lock guard anchor missing: %',f;end if;
  execute patched;
 end loop;
end$$;

-- Once migrated, the complete property/day stays on the versioned protocol.
-- A later legacy client cannot introduce a fresh unrelated original lock.
create function private.owner_legacy_close_insert_guard()returns trigger
language plpgsql security definer set search_path='' as $$declare props uuid[];d date;rid uuid;pid uuid;begin
 if TG_TABLE_NAME='restaurant_cashbook_closings'then rid:=new.restaurant_id;d:=new.close_date;props:=array(select property_id from public.bite_property_outlets where restaurant_id=rid);
 else d:=new.shift_date;props:=array[new.property_id];end if;
 for pid in select distinct unnest(props)order by 1 loop perform 1 from public.bite_properties where id=pid for update;end loop;
 perform private.owner_cash_lock_days(props,array[rid],array[d]);
 if exists(select 1 from private.owner_legacy_cash_reopens where property_id=any(props)and day=d)
 or exists(select 1 from private.owner_cash_closings where property_id=any(props)and day=d)then
  raise exception 'This business day uses versioned closing; review and save the next version in the property cashbook';end if;
 return new;
end$$;
create trigger aaa_owner_legacy_close_insert before insert on public.restaurant_cashbook_closings for each row execute function private.owner_legacy_close_insert_guard();
create trigger aaa_owner_legacy_close_insert before insert on public.bite_property_shift_closings for each row execute function private.owner_legacy_close_insert_guard();
revoke all on function private.owner_legacy_close_insert_guard()from public,anon,authenticated;

create function private.owner_cash_lock_legacy_outlet(p_restaurant uuid,p_day date)returns void
language plpgsql security definer set search_path='' as $$declare props uuid[];pid uuid;begin
 if auth.uid()is null or not public.has_restaurant_role(p_restaurant,array['owner'])then raise exception 'Only outlet Owner can close the cashbook'using errcode='42501';end if;
 props:=array(select property_id from public.bite_property_outlets where restaurant_id=p_restaurant);
 for pid in select distinct unnest(props)order by 1 loop perform 1 from public.bite_properties where id=pid for update;end loop;
 perform private.owner_cash_lock_days(props,array[p_restaurant],array[p_day]);
end$$;
revoke all on function private.owner_cash_lock_legacy_outlet(uuid,date)from public,anon;
grant execute on function private.owner_cash_lock_legacy_outlet(uuid,date)to authenticated;

-- Prevent old close endpoints from claiming an unchanged original receipt is a
-- new close after release. The current UI uses the full versioned cash_close.
do $$declare p regprocedure;src text;a text;begin
 p:='public.close_restaurant_cashbook_day(uuid,date,numeric,numeric,text)'::regprocedure;src:=pg_get_functiondef(p);
 a:='begin';if strpos(lower(src),a)=0 then raise exception 'Legacy restaurant closing anchor missing';end if;
 src:=regexp_replace(src,'\mbegin\M',$patch$begin
 perform private.owner_cash_lock_legacy_outlet(p_restaurant_id,p_close_date);
 if exists(select 1 from private.owner_legacy_cash_reopen_sources s join private.owner_legacy_cash_reopens r on r.id=s.reopen_id where s.restaurant_id=p_restaurant_id and r.day=p_close_date)then raise exception 'This day was reopened; review and save a new version in the property cashbook';end if;
 $patch$,'i');
 -- The legacy function is SECURITY INVOKER, so use a boolean helper instead of
 -- granting reads of private audit. This predicate follows its original table ACL.
 src:=replace(src,'exists(select 1 from private.owner_legacy_cash_reopen_sources s join private.owner_legacy_cash_reopens r on r.id=s.reopen_id where s.restaurant_id=p_restaurant_id and r.day=p_close_date)',
 'exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=p_restaurant_id and c.close_date=p_close_date and not private.owner_legacy_cash_unreleased(''restaurant'',c.id))');execute src;
 p:='private.bite_property_command_before_staff_permissions(uuid,text,jsonb,uuid)'::regprocedure;src:=pg_get_functiondef(p);
 a:='select id into v_closing from public.bite_property_shift_closings where property_id=p_property and shift_date=v_arrival;';
 if strpos(src,a)=0 then raise exception 'Legacy property closing anchor missing';end if;
 src:=replace(src,a,'if exists(select 1 from private.owner_legacy_cash_reopens where property_id=p_property and day=v_arrival)or exists(select 1 from private.owner_cash_closings where property_id=p_property and day=v_arrival)then raise exception ''Use the reviewed versioned closing for this business day'';end if;'||chr(10)||a);execute src;
end$$;
grant execute on function private.owner_legacy_cash_unreleased(text,uuid)to authenticated,service_role;

-- Extend the same operations request journal and lost-response recovery flow.
do $$declare p regprocedure;src text;a text;b text;begin
 p:='public.owner_operations_command(uuid,uuid,text,jsonb,uuid)'::regprocedure;src:=pg_get_functiondef(p);
 a:='when p_action in(''cash_close'',''cash_reopen'')then ''closeDay''';
 if strpos(src,a)=0 then raise exception 'Operations closing permission anchor missing';end if;
 src:=replace(src,a,'when p_action in(''cash_close'',''cash_reopen'',''legacy_cash_reopen'')then ''closeDay''');
 a:='elsif p_action=''cash_close''then';
 if strpos(src,a)=0 then raise exception 'Operations cash close branch missing';end if;
 src:=replace(src,a,$patch$elsif p_action='legacy_cash_reopen'then
  result:=private.owner_legacy_cash_reopen(p_property,day,p_request,p_payload);id:=(result->>'id')::uuid;
 elsif p_action='cash_close'then
  perform private.owner_cash_lock_days(array[p_property],'{}',array[day]);
  if nullif(p_payload->>'legacyReopenId','')::uuid is distinct from(select r.id from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day=day)then raise exception 'Reopened closing version changed; refresh and review before closing'using errcode='40001';end if;
  if exists(select 1 from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day=day)and nullif(p_payload->>'expectedClosingVersion','')::integer is distinct from greatest(1,coalesce((select max(c.closing_version)from private.owner_cash_closings c where c.property_id=p_property and c.day=day),0))then raise exception 'Reviewed closing version changed; refresh closing history'using errcode='40001';end if;
 $patch$);
 a:='where o.property_id=p_property and c.close_date=day)';
 if strpos(src,a)=0 then raise exception 'Operations legacy restaurant lock anchor missing';end if;
 src:=replace(src,a,'where o.property_id=p_property and c.close_date=day and private.owner_legacy_cash_unreleased(''restaurant'',c.id))');
 a:='where c.property_id=p_property and c.shift_date=day and c.locked)';
 if strpos(src,a)=0 then raise exception 'Operations legacy property lock anchor missing';end if;
 src:=replace(src,a,'where c.property_id=p_property and c.shift_date=day and c.locked and private.owner_legacy_cash_unreleased(''property'',c.id))');
 a:='insert into private.owner_cash_closings(property_id,day,opening_cash,counted_cash,expected_cash,difference,note,source_hash,snapshot,created_by)values(p_property,day,amount,n,expected,n-expected,notes,source_hash,entries,auth.uid())returning owner_cash_closings.id into id;';
 b:='insert into private.owner_cash_closings(property_id,day,opening_cash,counted_cash,expected_cash,difference,note,source_hash,snapshot,created_by,legacy_reopen_id)values(p_property,day,amount,n,expected,n-expected,notes,source_hash,entries,auth.uid(),nullif(p_payload->>''legacyReopenId'','''')::uuid)returning owner_cash_closings.id into id;';
 if strpos(src,a)=0 then raise exception 'Operations closing insertion anchor missing';end if;src:=replace(src,a,b);execute src;
end$$;

-- Enrich the existing scoped workspace; unchanged reports retain old snapshots.
do $$declare p regprocedure;src text;a text;begin
 p:='public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)'::regprocedure;src:=pg_get_functiondef(p);
 a:='where o.property_id=p_property and c.close_date=d';
 if strpos(src,a)=0 then raise exception 'Workspace legacy restaurant anchor missing';end if;
 src:=replace(src,a,a||' and private.owner_legacy_cash_unreleased(''restaurant'',c.id)');
 a:='where c.property_id=p_property and c.shift_date=d and c.locked';
 if strpos(src,a)=0 then raise exception 'Workspace legacy property anchor missing';end if;
 src:=replace(src,a,a||' and private.owner_legacy_cash_unreleased(''property'',c.id)');
 a:='''status'',case when c.locked then ''closed''else ''reopened''end';
 if strpos(src,a)=0 then raise exception 'Workspace modern closing anchor missing';end if;
 src:=replace(src,a,'''version'',c.closing_version,''legacyReopenId'',c.legacy_reopen_id,'||a);
 a:='with bills as(';if strpos(src,a)=0 then raise exception 'Workspace extension anchor missing';end if;
 src:=replace(src,a,$patch$
  v:=private.owner_legacy_cash_sources(p_property,d);
  out:=out||jsonb_build_object('legacyCashLocks',coalesce((select jsonb_agg(s-'snapshot')from jsonb_array_elements(v)s),'[]'),'legacyCashReview',jsonb_build_object('day',d,'sourceHash',md5(v::text),'canReopen',jsonb_array_length(v)>0 and private.owner_legacy_cash_can_reopen(p_property,v),
   'requiredOutletIds',coalesce((select jsonb_agg(o.restaurant_id order by o.restaurant_id)from public.bite_property_outlets o where o.property_id=p_property and(exists(select 1 from jsonb_array_elements(v)s where s->>'kind'='property')or exists(select 1 from jsonb_array_elements(v)s where s->>'restaurantId'=o.restaurant_id::text))),'[]')),
   'legacyCashReopens',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'day',r.day,'reason',r.reason,'reopenedAt',r.created_at,'sources',(select jsonb_agg(s-'snapshot')from jsonb_array_elements(r.sources)s))order by r.day desc,r.created_at desc)from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day between p_from-366 and p_to),'[]'));
  out:=jsonb_set(out,array['cashSnapshots',d::text,'closingVersion'],to_jsonb(greatest(case when exists(select 1 from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day=d)then 1 else 0 end,coalesce((select max(c.closing_version)from private.owner_cash_closings c where c.property_id=p_property and c.day=d),0))),true);
  out:=jsonb_set(out,array['cashSnapshots',d::text,'legacyReopenId'],coalesce(to_jsonb((select r.id from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day=d)),'null'::jsonb),true);
  with bills as(
 $patch$);execute src;
end$$;

comment on table private.owner_legacy_cash_reopens is 'Reviewed one-time release of original legacy day locks; immutable source snapshots retained. Reclose uses a new versioned owner_cash_closings row.';

-- Isolated candidate. No production apply until recovery and coordinated rollout.
-- Only unposted, independent manual unpaid bills. Never touch receipts/payments,
-- imported source identity, supplier obligations, or real order/provider records.

create or replace function private.owner_expense_delete_allowed(p_property uuid,p_restaurant uuid,p_id uuid)
returns boolean language sql stable set search_path='' as $fn$
 select exists(
  select 1 from private.owner_expense_bills b where b.id=p_id and b.property_id=p_property
   and b.restaurant_id is not distinct from p_restaurant
   and b.supplier_id is null and nullif(b.receipt_path,'') is null
   and not exists(select 1 from private.owner_expense_allocations a where a.bill_id=b.id)
   and not exists(select 1 from private.owner_expense_attachments a where a.expense_id=b.id)
   and not exists(select 1 from private.owner_operation_requests q where q.property_id=p_property
     and q.action='historical_unpaid_expenses' and (q.result->'bill_ids') ? b.id::text)
   and not exists(select 1 from private.owner_cash_closings c where c.property_id=p_property and c.day=b.bill_date and c.locked)
   and not exists(select 1 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=b.bill_date and c.locked)
   and not exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=b.bill_date)
 )
$fn$;
revoke all on function private.owner_expense_delete_allowed(uuid,uuid,uuid) from public,anon,authenticated;
-- Patch only the exact reviewed branches, preserving newer deployed operations logic.
do $patch$
declare
 f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text; t text; a text; z text;
begin
 if f is null or w is null then raise exception 'Required Owner operations functions missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$when p_action='expense_save'then 'expenseEntry'when p_action='expense_payment'then 'financeWrite'$a$;
 z:=$z$when p_action='expense_save'then 'expenseEntry'when p_action in('expense_payment','expense_delete')then 'financeWrite'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Expense permission anchor changed';end if;
 s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action='expense_delete' and (private.bite_property_role(p_property) is distinct from 'owner'
    or rights->>'finance' is distinct from 'true' or rights->>'financeWrite' is distinct from 'true'
    or (p_restaurant is not null and rights->>'owner' is distinct from 'true')) then
  raise exception 'Property owner required for expense deletion' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Owner permission anchor changed';end if;
 s:=replace(s,a,z);
 a:=$a$ elsif p_action='expense_payment' then$a$;
 z:=$z$ elsif p_action='expense_delete' then
  if p_payload->>'reviewed' is distinct from 'on' or length(notes) not between 3 and 500 then
   raise exception 'Confirm deletion and enter a reason of 3-500 characters' using errcode='22023';end if;
  select * into b from private.owner_expense_bills where owner_expense_bills.id=id
    and property_id=p_property and restaurant_id is not distinct from p_restaurant for update;
  if not found then raise exception 'Eligible expense not found in current workspace' using errcode='42501';end if;
  if b.updated_at is distinct from nullif(p_payload->>'expectedUpdated','')::timestamptz then
   raise exception 'Expense changed; reload current record' using errcode='22023';end if;
  perform private.owner_ops_assert_open_day(p_property,b.bill_date);
  if not private.owner_expense_delete_allowed(p_property,p_restaurant,id) then
   raise exception 'Expense is paid, linked, imported, or in a closed period; use a reviewed correction' using errcode='23514';end if;
  before_value:=to_jsonb(b);
  delete from private.owner_expense_bills where owner_expense_bills.id=id and property_id=p_property;
  if not found then raise exception 'Expense deletion not confirmed';end if;
  result:=jsonb_build_object('id',id,'deleted',true,'payment_changed',false);
  after_value:=result;
 elsif p_action='expense_payment' then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Expense command anchor changed';end if;
 s:=replace(s,a,z);
 execute s;
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if private.bite_property_role(p_property)='owner' and rights->>'finance'='true' and rights->>'financeWrite'='true'
    and (p_restaurant is null or rights->>'owner'='true') then
  out:=out||jsonb_build_object('expenseDeleteVersion',1,'expenseDeleteIds',coalesce((
   select jsonb_agg(e->>'id') from jsonb_array_elements(coalesce(out->'expenses','[]'::jsonb)) e
   where private.owner_expense_delete_allowed(p_property,p_restaurant,(e->>'id')::uuid)
  ),'[]'::jsonb));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Workspace return anchor changed';end if;
 execute replace(t,a,z);
end
$patch$;

-- Candidate only. Historical register snapshots, not canonical financial records.

alter table public.bite_owner_historical_entries add column correction_revision integer not null default 0 check(correction_revision>=0);
create table private.owner_history_reference_corrections(
 request_id uuid primary key,record_id uuid not null,original_request_id uuid not null,
 entry_kind text not null check(entry_kind in('room','pos')),scope_id uuid not null,
 actor_id uuid not null,action text not null check(action in('edit','void')),
 payload jsonb not null,before_row jsonb not null,after_row jsonb,
 result jsonb not null,created_at timestamptz not null default now()
);
alter table private.owner_history_reference_corrections enable row level security;
revoke all on private.owner_history_reference_corrections from public,anon,authenticated;
create unique index owner_history_reference_void_request_uidx on private.owner_history_reference_corrections(original_request_id) where action='void';
create index owner_history_reference_scope_idx on private.owner_history_reference_corrections(entry_kind,scope_id,created_at desc);

-- Preserve original request identity even after removing a mistaken reference snapshot
-- from active reports. Same-request retry cannot create it again.
create or replace function private.bite_history_reference_insert_guard()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if new.correction_revision<>0 then raise exception 'New reference revision must be zero' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('bite-history-original-request:'||new.request_id::text,0));
 if exists(select 1 from private.owner_history_reference_corrections c where c.original_request_id=new.request_id and c.action='void') then
  raise exception 'Original historical request was voided; review the retained record' using errcode='23505';end if;
 return new;
end
$fn$;
revoke all on function private.bite_history_reference_insert_guard() from public,anon,authenticated;
create trigger bite_history_reference_insert_guard before insert on public.bite_owner_historical_entries
for each row execute function private.bite_history_reference_insert_guard();

create or replace function private.bite_history_reference_owner(p_kind text,p_scope uuid)
returns boolean language sql stable set search_path='' as $fn$
 select auth.uid() is not null and p_scope is not null and case
 when p_kind='room' then exists(select 1 from public.bite_property_members m where m.property_id=p_scope and m.user_id=auth.uid() and m.active and m.role='owner')
   and coalesce(private.bite_can(p_scope,'guest_register'),false) and coalesce(private.bite_can(p_scope,'folios'),false)
 when p_kind='pos' then exists(select 1 from public.restaurant_members m where m.restaurant_id=p_scope and m.user_id=auth.uid() and m.role='owner')
   and coalesce(private.bite_restaurant_staff_can(p_scope,'restaurant_pos'),false)
 else false end
$fn$;
revoke all on function private.bite_history_reference_owner(text,uuid) from public,anon,authenticated;

create or replace function private.bite_historical_reference_correction(
 p_kind text,p_scope uuid,p_id uuid,p_request uuid,p_action text,p_expected_revision integer,
 p_reason text,p_changes jsonb,p_confirm boolean
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); h public.bite_owner_historical_entries%rowtype;
 original_id uuid; prior private.owner_history_reference_corrections%rowtype;
 payload jsonb; before_value jsonb; after_value jsonb; result jsonb;
 reason text:=btrim(coalesce(p_reason,'')); nm text; ph text; nt text;
 props uuid[]; outlets uuid[]; prop uuid; last_day date;
begin
 if not coalesce(private.bite_history_reference_owner(p_kind,p_scope),false) then raise exception 'Current scoped owner required' using errcode='42501';end if;
 if p_action is null or p_action not in('edit','void') or p_id is null or p_request is null
  or p_expected_revision is null or p_expected_revision<0 or p_confirm is distinct from true
  or length(reason) not between 3 and 500 or jsonb_typeof(p_changes) is distinct from 'object' then
  raise exception 'Confirm the reference correction with a reason and current revision' using errcode='22023';end if;
 if p_action='edit' then
  if (p_changes-array['customer_name','customer_phone','notes'])<>'{}'::jsonb
   or jsonb_typeof(p_changes->'customer_name') is distinct from 'string'
   or jsonb_typeof(p_changes->'customer_phone') is distinct from 'string'
   or jsonb_typeof(p_changes->'notes') is distinct from 'string' then
   raise exception 'Only the reviewed name, phone and reference note can be edited' using errcode='22023';end if;
  nm:=btrim(p_changes->>'customer_name');ph:=btrim(p_changes->>'customer_phone');nt:=btrim(p_changes->>'notes');
  if length(nm) not between 1 and 120 or length(ph)>24 or length(nt)>500 then raise exception 'Invalid reference details' using errcode='22023';end if;
  p_changes:=jsonb_build_object('customer_name',nm,'customer_phone',ph,'notes',nt);
 elsif p_changes<>'{}'::jsonb then raise exception 'Void cannot change reference details' using errcode='22023';end if;
 payload:=jsonb_build_object('record_id',p_id,'revision',p_expected_revision,'action',p_action,'reason',reason,'changes',p_changes);
 perform pg_advisory_xact_lock(hashtextextended(case when p_kind='room' then 'bite-history-bulk:' else 'bite-pos-history-bulk:' end||p_scope::text,0));
 perform pg_advisory_xact_lock(hashtextextended('bite-history-correction-request:'||p_request::text,0));
 if not coalesce(private.bite_history_reference_owner(p_kind,p_scope),false) then raise exception 'Current scoped owner required' using errcode='42501';end if;
 select * into prior from private.owner_history_reference_corrections c where c.request_id=p_request;
 if found then
  if prior.actor_id is distinct from actor or prior.entry_kind is distinct from p_kind or prior.scope_id is distinct from p_scope or prior.payload is distinct from payload then
   raise exception 'Correction request already used for different details' using errcode='23505';end if;
  return prior.result||jsonb_build_object('replayed',true);
 end if;
 select x.request_id into original_id from public.bite_owner_historical_entries x where x.id=p_id and x.entry_kind=p_kind
   and ((p_kind='room' and x.property_id=p_scope) or (p_kind='pos' and x.restaurant_id=p_scope));
 if not found then raise exception 'Current reference record unavailable' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('bite-history-original-request:'||original_id::text,0));
 select * into h from public.bite_owner_historical_entries x where x.id=p_id and x.request_id=original_id and x.entry_kind=p_kind
   and ((p_kind='room' and x.property_id=p_scope) or (p_kind='pos' and x.restaurant_id=p_scope)) for update;
 if not found or h.correction_revision is distinct from p_expected_revision then raise exception 'Reference changed; reopen the current record' using errcode='22023';end if;
 if h.guest_details ?| array['import_batch','import_line','import_source','import_ref','pos_import_batch','pos_import_line','pos_import_source','pos_import_ref'] then
  raise exception 'Imported source identity requires a reconciled correction' using errcode='23514';end if;
 -- A reference snapshot may still influence reviewed historical figures. Do not
 -- change a period with an existing Professional or legacy daily closing.
 if p_kind='room' then
  props:=array[p_scope];
  outlets:=array(select restaurant_id from public.bite_property_outlets where property_id=p_scope
    union select origin_restaurant_id from public.bite_properties where id=p_scope and origin_restaurant_id is not null);
 else
  outlets:=array[p_scope];
  props:=array(select property_id from public.bite_property_outlets where restaurant_id=p_scope
    union select id from public.bite_properties where origin_restaurant_id=p_scope);
 end if;
 for prop in select distinct x from unnest(props) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended('owner_ops_cash:'||prop::text,0));
 end loop;
 last_day:=coalesce(h.departure_date,h.record_date);
 if exists(select 1 from private.owner_cash_closings c where c.property_id=any(props) and c.locked and (c.day between h.record_date and last_day or c.day=h.received_date))
  or exists(select 1 from public.bite_property_shift_closings c where c.property_id=any(props) and c.locked and (c.shift_date between h.record_date and last_day or c.shift_date=h.received_date))
  or exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=any(outlets) and (c.close_date between h.record_date and last_day or c.close_date=h.received_date)) then
  raise exception 'Closed business period; use a reviewed accounting correction' using errcode='23514';end if;
 if not coalesce(private.bite_history_reference_owner(p_kind,p_scope),false) then raise exception 'Current scoped owner required' using errcode='42501';end if;
 before_value:=to_jsonb(h);
 if p_action='edit' then
  if nm=h.customer_name and ph=h.customer_phone and nt=h.notes then raise exception 'No reference details changed' using errcode='22023';end if;
  update public.bite_owner_historical_entries set customer_name=nm,customer_phone=ph,notes=nt,correction_revision=h.correction_revision+1
   where id=p_id returning to_jsonb(bite_owner_historical_entries.*) into after_value;
 else
  -- Retained original row and tombstone are committed atomically with removal.
  delete from public.bite_owner_historical_entries where id=p_id;
  if not found then raise exception 'Reference void was not confirmed';end if;
 end if;
 result:=jsonb_build_object('id',p_id,'action',p_action,'revision',h.correction_revision+1,'reference_only',true,'payment_changed',false,'replayed',false);
 insert into private.owner_history_reference_corrections(request_id,record_id,original_request_id,entry_kind,scope_id,actor_id,action,payload,before_row,after_row,result)
  values(p_request,p_id,original_id,p_kind,p_scope,actor,p_action,payload,before_value,after_value,result);
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail)
  values(actor,'owner_historical_reference_'||p_action,p_id,jsonb_build_object('request_id',p_request,'kind',p_kind,'scope_id',p_scope,'reason',reason,'original_retained',true));
 return result;
end
$fn$;
revoke all on function private.bite_historical_reference_correction(text,uuid,uuid,uuid,text,integer,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function private.bite_historical_reference_correction(text,uuid,uuid,uuid,text,integer,text,jsonb,boolean) to authenticated;
create or replace function public.bite_historical_reference_correction(
 p_kind text,p_scope uuid,p_id uuid,p_request uuid,p_action text,p_expected_revision integer,p_reason text,p_changes jsonb,p_confirm boolean
) returns jsonb language sql security invoker set search_path='' as $fn$
 select private.bite_historical_reference_correction(p_kind,p_scope,p_id,p_request,p_action,p_expected_revision,p_reason,p_changes,p_confirm)
$fn$;
revoke all on function public.bite_historical_reference_correction(text,uuid,uuid,uuid,text,integer,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.bite_historical_reference_correction(text,uuid,uuid,uuid,text,integer,text,jsonb,boolean) to authenticated;

-- Candidate only; apply after the reviewed owner_expense_delete_candidate.sql.
-- Independent manual hotel income/expense and restaurant cashbook notes only.
-- No changes to actual payments, source orders, payroll, opening balances or transfers.

create or replace function private.owner_manual_cashbook_scope(p_property uuid,p_restaurant uuid)
returns boolean language sql stable set search_path='' as $fn$
 select auth.uid() is not null and private.bite_property_role(p_property)='owner'
 and private.bite_staff_can(p_property,'daybook_entry')
 and not exists(select 1 from public.bite_property_outlets o where o.property_id=p_property
   and not exists(select 1 from public.restaurant_members m where m.restaurant_id=o.restaurant_id and m.user_id=auth.uid() and m.role='owner'))
 and (p_restaurant is null or (
   exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=p_restaurant)
   and not exists(select 1 from public.bite_property_outlets o where o.restaurant_id=p_restaurant and o.property_id<>p_property)))
$fn$;
revoke all on function private.owner_manual_cashbook_scope(uuid,uuid) from public,anon,authenticated;

create or replace function private.owner_manual_cashbook_day_open(p_property uuid,p_day date)
returns boolean language sql stable set search_path='' as $fn$
 select p_day between date '2000-01-01' and private.owner_ops_business_day(now())
 and not exists(select 1 from private.owner_cash_closings c where c.property_id=p_property and c.day=p_day and c.locked)
 and not exists(select 1 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=p_day and c.locked)
 and not exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=p_day)
$fn$;
revoke all on function private.owner_manual_cashbook_day_open(uuid,date) from public,anon,authenticated;

create or replace function private.owner_manual_cashbook_rows(p_property uuid,p_restaurant uuid,p_from date,p_to date)
returns jsonb language sql stable set search_path='' as $fn$
 with eligible as (
  select e.id,'hotel'::text source,'daybook:'||e.id::text as ledger_id,e.entry_date,
    case when e.kind='expense' then 'out' else 'in' end as direction,e.category,e.description,e.amount,e.method,e.account_note,md5(to_jsonb(e)::text) as version
   from public.bite_daily_book_entries e
   where e.property_id=p_property and e.kind in('income','expense') and e.staff_name=''
     and e.method in('Cash','UPI','Card','Bank Transfer')
     and e.entry_date between p_from and p_to and private.owner_manual_cashbook_day_open(p_property,e.entry_date)
  union all
  select e.id,'restaurant','cashbook:'||e.id::text,e.entry_date,e.direction,e.category,coalesce(e.description,''),e.amount,e.payment_method,''::text,md5(to_jsonb(e)::text)
   from public.restaurant_cashbook_manual_entries e
   where e.restaurant_id=p_restaurant and e.entry_date between p_from and p_to
     and private.owner_manual_cashbook_day_open(p_property,e.entry_date)
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'source',source,'ledgerId',ledger_id,'day',entry_date,'direction',direction,
  'category',category,'description',description,'amountPaise',round(amount*100),'method',method,'accountNote',account_note,'version',version)
  order by entry_date desc,ledger_id),'[]'::jsonb) from eligible
$fn$;
revoke all on function private.owner_manual_cashbook_rows(uuid,uuid,date,date) from public,anon,authenticated;

-- Extend the existing audited command/request protocol, preserving current live branches.
do $patch$
declare
 f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text;t text;a text;z text;
begin
 if f is null or w is null then raise exception 'Required Owner operations functions missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$when p_action in('expense_payment','expense_delete')then 'financeWrite'$a$;
 z:=$z$when p_action in('expense_payment','expense_delete','manual_cashbook_edit','manual_cashbook_delete')then 'financeWrite'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Manual cashbook rights anchor changed';end if;
 s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action in('manual_cashbook_edit','manual_cashbook_delete') and
  (rights->>'finance' is distinct from 'true' or rights->>'financeWrite' is distinct from 'true'
   or (p_restaurant is not null and rights->>'owner' is distinct from 'true')
   or not coalesce(private.owner_manual_cashbook_scope(p_property,p_restaurant),false)) then
  raise exception 'Current property and linked outlet owner required for cashbook correction' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Manual cashbook authorization anchor changed';end if;
 s:=replace(s,a,z);
 a:=$a$ elsif p_action='expense_delete' then$a$;
 z:=$z$ elsif p_action in('manual_cashbook_edit','manual_cashbook_delete') then
  declare
   src text:=p_payload->>'source'; old_day date; new_day date; lock_day date;
   label text; description_text text; account_text text; new_method text; new_amount numeric;
  begin
   if p_payload->>'reviewed' is distinct from 'on' or length(notes) not between 3 and 500
     or src is null or src not in('hotel','restaurant') or id is null then
    raise exception 'Confirm the manual cashbook correction with a reason' using errcode='22023';end if;
   if src='hotel' then
    select to_jsonb(e) into before_value from public.bite_daily_book_entries e where e.id=id and e.property_id=p_property
      and e.kind in('income','expense') and e.staff_name='' and e.method in('Cash','UPI','Card','Bank Transfer') for update;
   else
    select to_jsonb(e) into before_value from public.restaurant_cashbook_manual_entries e where e.id=id and e.restaurant_id=p_restaurant for update;
   end if;
   if before_value is null then raise exception 'Eligible manual cashbook entry not found' using errcode='42501';end if;
   if p_payload->>'expectedVersion' is distinct from md5(before_value::text) then
    raise exception 'Manual cashbook entry changed; reload current record' using errcode='22023';end if;
   old_day:=(before_value->>'entry_date')::date;
   new_day:=case when p_action='manual_cashbook_edit' then nullif(p_payload->>'day','')::date else old_day end;
   if new_day is null then raise exception 'Select a valid business date' using errcode='22023';end if;
   for lock_day in select distinct x from unnest(array[old_day,new_day]) x order by x loop
    perform private.owner_ops_assert_open_day(p_property,lock_day);
    if not coalesce(private.owner_manual_cashbook_day_open(p_property,lock_day),false) then
     raise exception 'Manual cashbook correction requires an open, valid business day' using errcode='23514';end if;
   end loop;
   if p_action='manual_cashbook_edit' then
    label:=btrim(coalesce(p_payload->>'category',''));description_text:=btrim(coalesce(p_payload->>'description',''));
    account_text:=btrim(coalesce(p_payload->>'accountNote',''));new_method:=p_payload->>'method';
    new_amount:=private.owner_ops_amount(p_payload,'amount');
    if length(label) not between 1 and 80 or length(description_text) not between 1 and 250 or length(account_text)>80
      or new_method is null or new_method not in('Cash','UPI','Card','Bank Transfer','Other')
      or (src='hotel' and new_method='Other') or (src='restaurant' and account_text<>'') then
     raise exception 'Invalid manual cashbook details' using errcode='22023';end if;
    if src='hotel' then
     update public.bite_daily_book_entries e set entry_date=new_day,category=label,description=description_text,amount=new_amount,method=new_method,account_note=account_text
      where e.id=id and e.property_id=p_property returning to_jsonb(e) into after_value;
    else
     update public.restaurant_cashbook_manual_entries e set entry_date=new_day,category=label,description=description_text,amount=new_amount,payment_method=new_method,updated_at=clock_timestamp()
      where e.id=id and e.restaurant_id=p_restaurant returning to_jsonb(e) into after_value;
    end if;
    if after_value is null then raise exception 'Manual cashbook change not confirmed';end if;
   else
    if src='hotel' then delete from public.bite_daily_book_entries e where e.id=id and e.property_id=p_property;
    else delete from public.restaurant_cashbook_manual_entries e where e.id=id and e.restaurant_id=p_restaurant;end if;
    if not found then raise exception 'Manual cashbook deletion not confirmed';end if;
   end if;
   result:=jsonb_build_object('id',id,'source',src,'action',p_action,'ledger_changed',true,'payment_changed',false);
  end;
 elsif p_action='expense_delete' then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Manual cashbook command anchor changed';end if;
 s:=replace(s,a,z);
 execute s;
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if rights->>'finance'='true' and rights->>'financeWrite'='true'
    and (p_restaurant is null or rights->>'owner'='true') and coalesce(private.owner_manual_cashbook_scope(p_property,p_restaurant),false) then
  out:=out||jsonb_build_object('manualCorrectionVersion',1,'manualCorrectionRows',
    private.owner_manual_cashbook_rows(p_property,p_restaurant,least(p_from,d),greatest(p_to,d)));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Manual cashbook workspace anchor changed';end if;
 execute replace(t,a,z);
end
$patch$;

-- Source-only candidate: correction of a mistakenly recorded expense payment,
-- NOT a supplier refund, money transfer or write-off of a genuine obligation.
-- Apply only after the reviewed manual cashbook and unpaid expense candidates.

create table private.owner_expense_payment_corrections(
 request_id uuid primary key,property_id uuid not null,restaurant_id uuid,
 bill_id uuid not null,original_allocation_id uuid not null unique,
 replacement_allocation_id uuid,actor_id uuid not null,
 correction_kind text not null check(correction_kind in('edit','void')),
 reason text not null,before_record jsonb not null,after_record jsonb,
 created_at timestamptz not null default now()
);
alter table private.owner_expense_payment_corrections enable row level security;
revoke all on private.owner_expense_payment_corrections from public,anon,authenticated;

-- The snapshot binds the bill, original allocation and its canonical source row.
-- Do not offer correction for detached, mismatched, demo or source-receipted rows.
create or replace function private.owner_expense_payment_correction_snapshot(p_property uuid,p_restaurant uuid,p_bill uuid,p_allocation uuid)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare b private.owner_expense_bills;a private.owner_expense_allocations;e jsonb;
begin
 select * into b from private.owner_expense_bills x where x.id=p_bill and x.property_id=p_property and x.restaurant_id is not distinct from p_restaurant;
 if not found then return null;end if;
 select * into a from private.owner_expense_allocations x where x.id=p_allocation and x.bill_id=b.id;
 if not found or a.method not in('Cash','UPI','Card','Bank Transfer') then return null;end if;
 if b.workspace='restaurant' and a.restaurant_expense_id is not null then
  select to_jsonb(x) into e from public.restaurant_expenses x where x.id=a.restaurant_expense_id and x.restaurant_id=p_restaurant
   and not x.is_demo and nullif(x.bill_path,'') is null and x.amount=a.amount and x.expense_date=a.payment_date and x.payment_method=a.method;
 elsif b.workspace in('hotel','shared') and a.property_expense_id is not null then
  select to_jsonb(x) into e from public.bite_property_expenses x where x.id=a.property_expense_id and x.property_id=p_property
   and x.amount=a.amount and x.expense_date=a.payment_date and x.method=a.method;
 else return null;end if;
 if e is null then return null;end if;
 if not coalesce(private.owner_manual_cashbook_day_open(p_property,b.bill_date),false)
  or not coalesce(private.owner_manual_cashbook_day_open(p_property,a.payment_date),false) then return null;end if;
 return jsonb_build_object('bill',to_jsonb(b),'allocation',to_jsonb(a),'source',e);
end
$fn$;
revoke all on function private.owner_expense_payment_correction_snapshot(uuid,uuid,uuid,uuid) from public,anon,authenticated;

create or replace function private.owner_expense_payment_correction_rows(p_property uuid,p_restaurant uuid,p_expenses jsonb)
returns jsonb language sql stable set search_path='' as $fn$
 with visible as (select (e->>'id')::uuid id from jsonb_array_elements(coalesce(p_expenses,'[]'::jsonb)) e),
 eligible as (select a.id,a.bill_id,a.payment_date,a.amount,a.method,a.reference,
  private.owner_expense_payment_correction_snapshot(p_property,p_restaurant,a.bill_id,a.id) snapshot
  from private.owner_expense_allocations a join visible v on v.id=a.bill_id)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'billId',bill_id,'day',payment_date,'amountPaise',round(amount*100),'method',method,'reference',reference,'version',md5(snapshot::text)) order by payment_date,id),'[]'::jsonb)
 from eligible where snapshot is not null
$fn$;
revoke all on function private.owner_expense_payment_correction_rows(uuid,uuid,jsonb) from public,anon,authenticated;

do $patch$
declare f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text;t text;a text;z text;
begin
 if f is null or w is null then raise exception 'Required Owner operations functions missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$when p_action in('expense_payment','expense_delete','manual_cashbook_edit','manual_cashbook_delete')then 'financeWrite'$a$;
 z:=$z$when p_action in('expense_payment','expense_delete','manual_cashbook_edit','manual_cashbook_delete','expense_payment_correct')then 'financeWrite'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid expense rights anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action='expense_payment_correct' and (rights->>'finance' is distinct from 'true' or rights->>'financeWrite' is distinct from 'true'
  or (p_restaurant is not null and rights->>'owner' is distinct from 'true')
  or not coalesce(private.owner_manual_cashbook_scope(p_property,p_restaurant),false)) then
  raise exception 'Current property and linked outlet owner required for expense payment correction' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid expense permission anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ elsif p_action='expense_payment' then$a$;
 z:=$z$ elsif p_action='expense_payment_correct' then
  declare
   allocation_id uuid:=nullif(p_payload->>'paymentId','')::uuid;
   correction_kind text:=p_payload->>'correctionKind';
   allocation private.owner_expense_allocations;
   corrected_amount numeric; corrected_day date; lock_day date; corrected_ref text;
   replacement uuid; snapshot jsonb; next_snapshot jsonb; source_uuid uuid; source_locked uuid;
  begin
   if p_payload->>'reviewed' is distinct from 'on' or p_payload->>'mistakenRecord' is distinct from 'on'
    or correction_kind is null or correction_kind not in('edit','void') or allocation_id is null or id is null
    or length(notes) not between 8 and 500 then raise exception 'Confirm that this payment was incorrectly recorded and provide a reason of at least eight characters' using errcode='22023';end if;
   select * into b from private.owner_expense_bills x where x.id=id and x.property_id=p_property and x.restaurant_id is not distinct from p_restaurant for update;
   if not found then raise exception 'Eligible expense bill not found' using errcode='42501';end if;
   select * into allocation from private.owner_expense_allocations x where x.id=allocation_id and x.bill_id=b.id for update;
   if not found then raise exception 'Current payment allocation not found; reopen the bill' using errcode='22023';end if;
   corrected_day:=allocation.payment_date;
   if correction_kind='edit' then
    corrected_amount:=private.owner_ops_amount(p_payload,'amount');corrected_day:=nullif(p_payload->>'day','')::date;
    corrected_ref:=btrim(coalesce(p_payload->>'reference',''));
    if corrected_day is null or corrected_day<b.bill_date or method is null or length(corrected_ref) not between 1 and 250 then raise exception 'Enter the actual corrected payment date, method and reference' using errcode='22023';end if;
    select coalesce(sum(x.amount),0) into paid from private.owner_expense_allocations x where x.bill_id=b.id and x.id<>allocation.id;
    if corrected_amount>b.amount-paid then raise exception 'Corrected payment exceeds remaining expense' using errcode='23514';end if;
   end if;
   for lock_day in select distinct x from unnest(array[b.bill_date,allocation.payment_date,corrected_day]) x order by x loop
    perform private.owner_ops_assert_open_day(p_property,lock_day);
    if not coalesce(private.owner_manual_cashbook_day_open(p_property,lock_day),false) then
     raise exception 'Expense correction requires open business days' using errcode='23514';end if;
   end loop;
   if allocation.restaurant_expense_id is not null then
    source_uuid:=allocation.restaurant_expense_id;
    select x.id into source_locked from public.restaurant_expenses x where x.id=source_uuid and x.restaurant_id=p_restaurant for update;
   else
    source_uuid:=allocation.property_expense_id;
    select x.id into source_locked from public.bite_property_expenses x where x.id=source_uuid and x.property_id=p_property for update;
   end if;
   if source_locked is null then raise exception 'Canonical expense payment unavailable' using errcode='23514';end if;
   snapshot:=private.owner_expense_payment_correction_snapshot(p_property,p_restaurant,b.id,allocation.id);
   if snapshot is null then raise exception 'Payment source is linked, inconsistent, receipted or closed; reviewed correction unavailable' using errcode='23514';end if;
   if p_payload->>'expectedVersion' is distinct from md5(snapshot::text) then raise exception 'Payment changed; reload the current bill' using errcode='22023';end if;
   -- Retain the original payment and canonical source before retiring them.
   -- The allocation FK and existing immutable guard stay intact. Only this
   -- transaction can remove the private allocation; direct clients cannot.
   insert into private.owner_expense_payment_corrections(request_id,property_id,restaurant_id,bill_id,original_allocation_id,actor_id,correction_kind,reason,before_record)
   values(p_request,p_property,p_restaurant,b.id,allocation.id,auth.uid(),correction_kind,notes,snapshot);
   delete from private.owner_expense_allocations x where x.id=allocation.id and x.bill_id=b.id;
   if not found then raise exception 'Original allocation removal not confirmed';end if;
   if allocation.restaurant_expense_id is not null then
    delete from public.restaurant_expenses x where x.id=source_uuid and x.restaurant_id=p_restaurant;
   else
    delete from public.bite_property_expenses x where x.id=source_uuid and x.property_id=p_property;
   end if;
   if not found then raise exception 'Canonical payment correction not confirmed';end if;
   if correction_kind='edit' then
    replacement:=private.owner_ops_expense_pay(b.id,corrected_amount,corrected_day,method,corrected_ref);
    next_snapshot:=private.owner_expense_payment_correction_snapshot(p_property,p_restaurant,b.id,replacement);
    if next_snapshot is null then raise exception 'Replacement payment reconciliation failed';end if;
   end if;
   update private.owner_expense_payment_corrections x set replacement_allocation_id=replacement,after_record=next_snapshot where x.request_id=p_request;
   update private.owner_expense_bills x set updated_at=clock_timestamp() where x.id=b.id;
   before_value:=jsonb_build_object('allocation_id',allocation.id,'canonical_source_id',source_uuid,'amount',allocation.amount,'date',allocation.payment_date,'method',allocation.method,'original_retained',true);
   result:=jsonb_build_object('id',b.id,'paymentId',allocation.id,'replacementPaymentId',replacement,'correctionKind',correction_kind,'ledger_changed',true,'payment_changed',false,'original_retained',true);
   after_value:=result;
  end;
 elsif p_action='expense_payment' then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid expense command anchor changed';end if;execute replace(s,a,z);
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if rights->>'finance'='true' and rights->>'financeWrite'='true' and (p_restaurant is null or rights->>'owner'='true')
   and coalesce(private.owner_manual_cashbook_scope(p_property,p_restaurant),false) then
  out:=out||jsonb_build_object('expensePaymentCorrectionVersion',1,'expensePaymentCorrectionRows',
    private.owner_expense_payment_correction_rows(p_property,p_restaurant,out->'expenses'));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Paid expense workspace anchor changed';end if;execute replace(t,a,z);
end
$patch$;

-- Read-only reporting projection candidate: never change the existing closing ledger or its hash.
-- Only apply in disposable QA until recovery and deployment gates are satisfied.

create or replace function private.owner_accounting_review(
 p_property uuid,p_restaurant uuid,p_from date,p_to date
) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare
 rights jsonb; result jsonb; n bigint; unique_n bigint; bad bigint;
 components jsonb; whole_months boolean; supplemental jsonb; month_review jsonb;
begin
 if auth.uid() is null or p_property is null then
  raise exception 'Current property membership required' using errcode='42501';
 end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if (rights->>'finance')::boolean is distinct from true then
  raise exception 'Reporting permission required' using errcode='42501';
 end if;
 if p_from is null or p_to is null or p_from<'2000-01-01'::date or p_to<p_from or p_to-p_from>366
  or p_to>(now() at time zone 'Asia/Kolkata')::date then
  raise exception 'Choose a valid historical/current period of up to 367 days' using errcode='22023';
 end if;
 select count(*),count(distinct id),count(*) filter(where id is null or id='' or day is null or day not between p_from and p_to
 or amount_paise is null or amount_paise<0 or amount_paise>9007199254740991
 or direction is null or direction not in('in','out','noncash'))
 into n,unique_n,bad from private.owner_ops_ledger(p_property,p_from,p_to);
 if n>25000 or n<>unique_n or bad>0 then
  raise exception 'Accounting source has incomplete, duplicate or invalid records; choose a smaller period or review sources' using errcode='22023';
 end if;
 with base as materialized (
  select * from private.owner_ops_ledger(p_property,p_from,p_to)
 ), cash as (
  select c.entry_id,c.source_type,c.category,c.direction,c.entry_date
  from public.restaurant_cashbook_entries c
  where c.entry_date between p_from and p_to
   and exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=c.restaurant_id)
 ), classified as (
  select l.id,l.amount_paise,l.source,l.method,
   case
    when l.kind in('sale','sale-adjustment') and l.direction='noncash' and l.source in('hotel','pos','online')
     then 'recorded_billed_sale'
    when l.id like 'cashbook:%' then
     case
      -- Free-text manual categories are not proof of a sale, expense, or customer receipt.
      when c.source_type='manual' then case l.direction when 'in' then 'manual_in_review' when 'out' then 'manual_out_review' else 'unclassified' end
      when c.source_type in('order_payment','customer_ledger_payment') and l.direction='in'
       then case when l.method in('cash','upi','card','bank') then 'customer_receipt' else 'unverified_receipt_method' end
      when c.source_type='order_refund' and l.direction='out' then 'refund_paid'
      when c.source_type in('purchase','supplier_payment') and l.direction='out' then 'supplier_paid'
      when c.source_type='employee_payment' and l.direction='out'
       then case c.category when 'Employee Advance' then 'staff_advance_paid' when 'Employee Salary' then 'salary_paid' when 'Employee Bonus' then 'bonus_paid' else 'staff_payment_review' end
      when c.source_type='expense' and l.direction='out' then 'expense_paid'
      else 'unclassified' end
    when l.id like 'folio:%' then
     case
      when e.kind='payment' and l.direction='in' then case when l.method in('cash','upi','card','bank') then 'customer_receipt' else 'unverified_receipt_method' end
      when e.kind='advance' and l.direction='in' then 'guest_advance_received'
      when e.kind='deposit_hold' and l.direction='in' then 'deposit_received'
      when e.kind='deposit_return' and l.direction='out' then 'deposit_returned'
      when e.kind='deposit_apply' and l.deposit_applied then 'deposit_applied_noncash'
      when e.kind='refund' and l.direction='out' then 'refund_paid'
      else 'unclassified' end
    when l.id like 'daybook:%' then
     case
      when b.kind='opening' and l.direction='in' then 'opening_balance'
      when b.kind='income' and l.direction='in' then 'other_recorded_income'
      when b.kind='transfer_in' and l.direction='in' then 'transfer_in'
      when b.kind='transfer_out' and l.direction='out' then 'transfer_out'
      when b.kind='expense' and l.direction='out' then 'expense_paid'
      when b.kind='staff_advance' and l.direction='out' then 'staff_advance_paid'
      when b.kind='salary_expense' and l.direction='noncash' then 'salary_accrued'
      when b.kind='salary_payment' and l.direction='out' then 'salary_paid'
      else 'unclassified' end
    when l.id like 'property-expense:%' and l.direction='out' then 'expense_paid'
    else 'unclassified'
   end classification
  from base l
  left join cash c on l.id='cashbook:'||c.entry_id::text and c.entry_date=l.day and c.direction=l.direction
  left join public.bite_daily_book_entries b on l.id='daybook:'||b.id::text and b.property_id=p_property and b.entry_date=l.day
  left join public.bite_folio_entries e on l.id='folio:'||e.id::text and e.property_id=p_property and e.status='confirmed' and private.owner_ops_business_day(e.created_at)=l.day
 ), grouped as (
  select classification,count(*) record_count,sum(amount_paise) amount_paise
  from classified group by classification
 )
 select jsonb_build_object(
  'version',1,'from',p_from,'to',p_to,'record_count',n,
  'basis','source_classification_review_only','business_day_cutoff','11:00 Asia/Kolkata',
  'groups',coalesce((select jsonb_agg(jsonb_build_object('classification',g.classification,'count',g.record_count,'amount_paise',g.amount_paise::text) order by g.classification) from grouped g),'[]'::jsonb),
  'classified_count',coalesce((select sum(record_count) from grouped),0),
  'manual_or_unclassified_count',coalesce((select sum(record_count) from grouped where classification in('manual_in_review','manual_out_review','unclassified','staff_payment_review','unverified_receipt_method')),0),
  'ledger_posted',false,'profit_verified',false,'bank_reconciled',false
 ) into result;
 if (result->>'classified_count')::bigint<>n then
  raise exception 'Accounting source mapping is not one-to-one' using errcode='22023';
 end if;

 -- Full-property evidence, not profit. The bill-date expense basis is independent of payment dates.
 whole_months:=p_from=date_trunc('month',p_from)::date
  and p_to=(date_trunc('month',p_to)+interval '1 month - 1 day')::date;
 with outlets as materialized (
  select distinct restaurant_id from public.bite_property_outlets where property_id=p_property
 ), billed as (
  select source,count(*) as billed_count,sum(amount_paise)::numeric paise
  from private.owner_ops_ledger(p_property,p_from,p_to)
  where kind in('sale','sale-adjustment') and direction='noncash' and source in('hotel','pos','online')
  group by source
 ), bills as materialized (
  select b.id,b.amount,coalesce((select sum(a.amount) from private.owner_expense_allocations a
    where a.bill_id=b.id and a.payment_date<=p_to),0) paid_asof
  from private.owner_expense_bills b where b.property_id=p_property and b.bill_date between p_from and p_to
 ), legacy_restaurant as (
  select e.amount from public.restaurant_expenses e
  where e.restaurant_id in(select restaurant_id from outlets) and not e.is_demo and e.expense_date between p_from and p_to
   and not exists(select 1 from private.owner_expense_allocations a where a.restaurant_expense_id=e.id)
 ), legacy_hotel as (
  select e.amount from public.bite_property_expenses e where e.property_id=p_property and e.expense_date between p_from and p_to
   and not exists(select 1 from private.owner_expense_allocations a where a.property_expense_id=e.id)
 ), manual_costs as (
  select kind,amount from public.bite_daily_book_entries where property_id=p_property
   and entry_date between p_from and p_to and kind in('expense','salary_expense')
 ), payroll as (
  select approved_gross,approved_bonus,approved_deduction
  from public.restaurant_employee_salary_closings c
  where whole_months and c.restaurant_id in(select restaurant_id from outlets)
   and c.period_month between p_from and p_to and c.owner_recalled_at is null
 ), component_rows as (
  select 'hotel_billed' key,coalesce((select b.billed_count from billed b where source='hotel'),0) count_rows,
    coalesce((select paise from billed where source='hotel'),0) paise
  union all select 'pos_billed',coalesce((select b.billed_count from billed b where source='pos'),0),coalesce((select paise from billed where source='pos'),0)
  union all select 'online_food_billed',coalesce((select b.billed_count from billed b where source='online'),0),coalesce((select paise from billed where source='online'),0)
  union all select 'expense_bills_incurred',count(*),coalesce(sum(amount)*100,0) from bills
  union all select 'selected_bills_paid_asof',count(*) filter(where paid_asof>0),coalesce(sum(paid_asof)*100,0) from bills
  union all select 'selected_bills_due_asof',count(*) filter(where amount>paid_asof),coalesce(sum(greatest(amount-paid_asof,0))*100,0) from bills
  union all select 'legacy_restaurant_expense',count(*),coalesce(sum(amount)*100,0) from legacy_restaurant
  union all select 'legacy_hotel_expense',count(*),coalesce(sum(amount)*100,0) from legacy_hotel
  union all select 'manual_expense',count(*),coalesce(sum(amount)*100,0) from manual_costs where kind='expense'
  union all select 'manual_salary_accrued',count(*),coalesce(sum(amount)*100,0) from manual_costs where kind='salary_expense'
  union all select 'approved_salary_gross',count(*),coalesce(sum(approved_gross)*100,0) from payroll where whole_months
  having whole_months
  union all select 'approved_salary_bonus',count(*),coalesce(sum(approved_bonus)*100,0) from payroll where whole_months
  having whole_months
  union all select 'approved_salary_deductions',count(*),coalesce(sum(approved_deduction)*100,0) from payroll where whole_months
  having whole_months
 )
 select jsonb_build_object(
  'basis','period_source_evidence_only','scope','combined_property','full_payroll_months',whole_months,
  'rows',coalesce((select jsonb_agg(jsonb_build_object('key',key,'count',count_rows,'amount_paise',round(paise,0)::text) order by key) from component_rows),'[]'),
  'invalid_expense_allocations',(select count(*) from bills where paid_asof<0 or paid_asof>amount),
  'net_profit',null,'profit_verified',false
 ) into components;
 -- Do not hide a corrupt allocation by silently flooring the due balance.
 if (components->>'invalid_expense_allocations')::bigint>0 then
  raise exception 'Expense allocation exceeds the original bill; review the source' using errcode='22023';
 end if;

 -- Read recorded evidence on the original source's date basis, not today's price/rate.
 -- Null means no usable observations; partial known sums are explicitly not complete totals.
 with outlets as materialized (
  select distinct restaurant_id from public.bite_property_outlets where property_id=p_property
 ), sales as materialized (
  select l.ref,l.source from private.owner_ops_ledger(p_property,p_from,p_to) l
   where l.kind in('sale','sale-adjustment') and l.direction='noncash'
 ), online as (
  select s.ref,f.tax_amount,f.commission_amount,f.provider_fee_actual,f.refund_amount_actual
  from sales s left join public.order_financials f on f.order_id::text=s.ref
   and f.restaurant_id in(select restaurant_id from outlets) and not f.is_demo and f.currency='INR'
   and f.payment_status in('paid','partially_refunded','refunded')
  where s.source='online'
 ), hotel as (
  select s.ref,case when jsonb_typeof(f.invoice_snapshot->'gst')='array'
   then f.invoice_snapshot->'gst' end gst
  from sales s join public.bite_folios f on f.id::text=s.ref and f.property_id=p_property
   where s.source='hotel'
 ), hotel_tax as (
  select h.ref,case when jsonb_array_length(h.gst)>0 and not exists(
   select 1 from jsonb_array_elements(h.gst) x
   where jsonb_typeof(x->'cgst') is distinct from 'number' or jsonb_typeof(x->'sgst') is distinct from 'number'
  ) then (select sum((x->>'cgst')::numeric+(x->>'sgst')::numeric) from jsonb_array_elements(h.gst)x) end amount
  from hotel h
 ), stock as (
  select m.id,m.movement_type,m.quantity,m.unit_cost,
   exists(select 1 from private.owner_recipe_use_movements lm
    join private.owner_recipe_uses u on u.id=lm.use_id
    where lm.movement_id=m.id and lm.item_id=m.inventory_item_id
     and u.property_id=p_property and u.restaurant_id=m.restaurant_id and u.day=m.movement_date
     and u.status='applied' and m.owner_recipe_use_id=u.id) recipe
  from public.restaurant_stock_movements m
  where m.restaurant_id in(select restaurant_id from outlets) and m.movement_date between p_from and p_to
 ), settlement as (
  select s.id,s.commission_total,s.provider_fees_actual,s.net_payable,s.status,s.paid_at,
   r.received_amount,r.matched,r.review_date,r.expected_net
  from public.restaurant_settlements s left join private.owner_settlement_reviews r
   on r.settlement_id=s.id and r.restaurant_id=s.restaurant_id
  where s.restaurant_id in(select restaurant_id from outlets) and s.currency='INR'
   and s.period_end between p_from and p_to
 ), evidence_rows as (
  select 'hotel_invoice_gst' key,amount from hotel_tax
  union all select 'standalone_pos_tax_missing',null::numeric from sales where source='pos'
  union all select 'online_recorded_tax',tax_amount from online
  union all select 'online_recorded_commission',commission_amount from online
  union all select 'online_provider_fee',provider_fee_actual from online
  union all select 'online_provider_refund',refund_amount_actual from online
  union all select 'recipe_recorded_cost',case when unit_cost>0 and quantity>0 then round(quantity*unit_cost,2) end from stock where recipe and movement_type='adjustment_out'
  union all select 'waste_recorded_cost',case when unit_cost>0 and quantity>0 then round(quantity*unit_cost,2) end from stock where movement_type='wastage'
  union all select 'other_stock_out_cost',case when unit_cost>0 and quantity>0 then round(quantity*unit_cost,2) end from stock where movement_type='adjustment_out' and not recipe
  union all select 'settlement_recorded_commission',commission_total from settlement
  union all select 'settlement_recorded_provider_fee',provider_fees_actual from settlement
  union all select 'settlement_expected_net',net_payable from settlement
  union all select 'settlement_owner_matched_receipt',case when matched and review_date<=p_to and expected_net=net_payable and received_amount=net_payable then received_amount end from settlement
 ), keys as (
  select unnest(array['hotel_invoice_gst','standalone_pos_tax_missing','online_recorded_tax','online_recorded_commission','online_provider_fee','online_provider_refund','recipe_recorded_cost','waste_recorded_cost','other_stock_out_cost','settlement_recorded_commission','settlement_recorded_provider_fee','settlement_expected_net','settlement_owner_matched_receipt']) key
 ), totals as (
  select k.key,count(e.key) source_count,count(e.amount) filter(where e.amount>=0 and e.amount<=90071992547409.91) known_count,
   sum(e.amount) filter(where e.amount>=0 and e.amount<=90071992547409.91) amount
   from keys k left join evidence_rows e on e.key=k.key group by k.key
 )
 select jsonb_build_object('basis','recorded_source_evidence_only','rows',
  jsonb_agg(jsonb_build_object('key',t.key,'count',t.source_count,'known_count',t.known_count,
    'amount_paise',case when t.known_count>0 then round(t.amount*100,0)::text else null end) order by t.key),
  'external_ota_reconciled',false,'inventory_valuation_verified',false,'statutory_tax_verified',false,
  'settlement_historical_asof_verified',false,'profit_verified',false) into supplemental from totals t;

 -- This is a read-only monthly preparation review, not a period lock or verified P&L.
 -- Reuse the exact daily closing source hash; never recompute it with a different projection.
 with days as (
  select generate_series(p_from::timestamp,p_to::timestamp,interval '1 day')::date as day
 ), ledger as materialized (
  select * from private.owner_ops_ledger(p_property,p_from,p_to)
 ), hashes as (
  select l.day,md5(coalesce(string_agg(to_jsonb(l)::text,'|' order by l.id),'')) source_hash,
   jsonb_agg(to_jsonb(l) order by l.id) snapshot,
   coalesce(sum(case when l.method='cash' and not l.deposit_applied and l.direction='in' then l.amount_paise
     when l.method='cash' and not l.deposit_applied and l.direction='out' then -l.amount_paise else 0 end),0)/100 cash_delta,
   count(*) filter(where l.method='cash' and not l.deposit_applied and l.direction in('in','out')) cash_rows
  from ledger l group by l.day
 ), daily as (
  select d.day,coalesce(h.cash_rows,0)>0 cash_activity,
   c.id is not null locked,c.difference,
   -- Keep the v1 response field, but flag any inconsistency in saved closing evidence.
   c.id is not null and (
    c.source_hash is distinct from coalesce(h.source_hash,md5(''))
    or c.snapshot is distinct from coalesce(h.snapshot,'[]'::jsonb)
    or c.expected_cash is distinct from c.opening_cash+coalesce(h.cash_delta,0)
    or c.difference is distinct from c.counted_cash-c.expected_cash
   ) changed_source,
   exists(select 1 from private.owner_cash_closings x where x.property_id=p_property and x.day=d.day and not x.locked) reopened,
   (exists(select 1 from public.bite_property_shift_closings x where x.property_id=p_property and x.shift_date=d.day)
    or exists(select 1 from public.restaurant_cashbook_closings x where x.close_date=d.day and exists(
     select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=x.restaurant_id))) legacy_record,
   (select count(*) from public.bite_folio_entries e where e.property_id=p_property and e.status='pending'
     and e.kind in('payment','advance','deposit_hold','refund','deposit_return') and private.owner_ops_business_day(e.created_at)=d.day) pending_receipts
  from days d left join hashes h on h.day=d.day
  left join private.owner_cash_closings c on c.property_id=p_property and c.day=d.day and c.locked
 ), history as materialized (
  select h.entry_kind,h.record_date,h.received_date,h.received_amount,h.amount
  from public.bite_owner_historical_entries h where
   ((h.entry_kind='room' and h.property_id=p_property) or
    (h.entry_kind='pos' and exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=h.restaurant_id)))
   and (h.record_date between p_from and p_to or h.received_date between p_from and p_to)
 )
 select jsonb_build_object(
  'basis','monthly_preparation_only','from',p_from,'to',p_to,
  'single_calendar_month',p_from=date_trunc('month',p_from)::date and p_to=(p_from+interval '1 month - 1 day')::date,
  'period_ended',p_to<private.owner_ops_business_day(now()),
  'days',p_to-p_from+1,
  'cash_activity_days',count(*) filter(where d.cash_activity),
  'locked_days',count(*) filter(where d.locked),
  'cash_days_without_current_close',count(*) filter(where d.cash_activity and not d.locked),
  'changed_locked_days',count(*) filter(where d.changed_source),
  'variance_days',count(*) filter(where d.locked and d.difference<>0),
  'reopened_days',count(*) filter(where d.reopened),
  'legacy_record_days',count(*) filter(where d.legacy_record),
  'pending_receipts',coalesce(sum(d.pending_receipts),0),
  'history_room_bills',(select count(*) from history h where h.entry_kind='room' and h.record_date between p_from and p_to),
  'history_pos_bills',(select count(*) from history h where h.entry_kind='pos' and h.record_date between p_from and p_to),
  'history_dated_receipts',(select count(*) from history h where h.received_amount>0 and h.received_date between p_from and p_to),
  'history_undated_receipts',(select count(*) from history h where h.received_amount>0 and h.received_date is null and h.record_date between p_from and p_to),
  -- Historical register amounts are reference metadata only. Do not post or
  -- combine the distinct service-date and actual receipt-date projections.
  'history_room_billed_paise',(select trunc(coalesce(sum(h.amount),0)*100)::text from history h where h.entry_kind='room' and h.record_date between p_from and p_to),
  'history_pos_billed_paise',(select trunc(coalesce(sum(h.amount),0)*100)::text from history h where h.entry_kind='pos' and h.record_date between p_from and p_to),
  'history_dated_received_paise',(select trunc(coalesce(sum(h.received_amount),0)*100)::text from history h where h.received_amount>0 and h.received_date between p_from and p_to),
  'history_undated_received_paise',(select trunc(coalesce(sum(h.received_amount),0)*100)::text from history h where h.received_amount>0 and h.received_date is null and h.record_date between p_from and p_to),
  'review_days',coalesce(jsonb_agg(jsonb_build_object('day',d.day,'missing_close',d.cash_activity and not d.locked,
   'changed_source',d.changed_source,'variance',d.locked and d.difference<>0,'reopened',d.reopened,
   'legacy_record',d.legacy_record,'pending_receipts',d.pending_receipts) order by d.day)
   filter(where (d.cash_activity and not d.locked) or d.changed_source or (d.locked and d.difference<>0)
   or d.reopened or d.legacy_record or d.pending_receipts>0),'[]'),
  'bank_reconciled',false,'historical_postings_verified',false,'profit_verified',false,
  'month_locked',false,'final_close_available',false
 ) into month_review from daily d;
 return result||jsonb_build_object('period_components',components,'supplemental_evidence',supplemental,'monthly_preparation',month_review);
end
$fn$;
revoke all on function private.owner_accounting_review(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function private.owner_accounting_review(uuid,uuid,date,date) to authenticated;

-- Public invoker wrapper, no arbitrary source IDs or privileged writes. Internal helper repeats auth checks.
create or replace function public.owner_accounting_review(p_property uuid,p_restaurant uuid,p_from date,p_to date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.owner_accounting_review(p_property,p_restaurant,p_from,p_to)
$$;
revoke all on function public.owner_accounting_review(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function public.owner_accounting_review(uuid,uuid,date,date) to authenticated;

-- Older workspaces omit the field. The client therefore stays usable during a
-- frontend-first rollout. Preserve subsequent workspace extensions on upgrade.
do $capability$
declare
 workspace regprocedure := 'public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)'::regprocedure;
 definition text := pg_get_functiondef(workspace);
 anchor constant text := ' return out;';
 marker constant text := 'accountingReviewVersion';
 capability constant text := $patch$ if rights->>'finance'='true' and to_regprocedure('public.owner_accounting_review(uuid,uuid,date,date)') is not null then
  out:=out||jsonb_build_object('accountingReviewVersion',1);
 end if;$patch$;
 addition constant text := capability||E'\n'||anchor;
begin
 -- A later reviewed workspace extension may be inserted before return out.
 -- Recognize the exact existing block only, with exactly one capability marker.
 if length(definition)-length(replace(definition,capability,''))=length(capability)
    and length(definition)-length(replace(definition,marker,''))=length(marker) then return; end if;
 if strpos(definition,marker)>0 or length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
  raise exception 'Accounting review workspace capability anchor changed';
 end if;
 execute replace(definition,anchor,addition);
end;
$capability$;

-- Read-only isolated candidate. Never posts, closes or reopens a day/month.
-- Uses the exact existing Professional daily closing snapshot/hash algorithm.

create or replace function private.owner_month_cash_integrity(p_property uuid,p_restaurant uuid,p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid();rights jsonb;last_day date;today date:=private.owner_ops_business_day(now());out jsonb;
begin
 if actor is null or p_property is null then raise exception 'Current property owner required' using errcode='42501';end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if private.bite_property_role(p_property) is distinct from 'owner' or rights->>'finance' is distinct from 'true'
  or (p_restaurant is not null and rights->>'owner' is distinct from 'true')
  or exists(select 1 from public.bite_property_outlets o where o.property_id=p_property
   and not exists(select 1 from public.restaurant_members m where m.restaurant_id=o.restaurant_id and m.user_id=actor and m.role='owner')) then
  raise exception 'Property-wide owner financial review required' using errcode='42501';end if;
 if p_month is null or p_month<'2000-01-01'::date or p_month<>date_trunc('month',p_month::timestamp)::date or p_month>=today then
  raise exception 'Choose a completed business month starting on day one' using errcode='22023';end if;
 last_day:=(p_month+interval '1 month' - interval '1 day')::date;
 if last_day>=today then raise exception 'Choose a completed business month' using errcode='22023';end if;
 with dates as (select p_month+i as day from generate_series(0,last_day-p_month)i),
 ledger as materialized (select * from private.owner_ops_ledger(p_property,p_month,last_day)),
 current_rows as (
  select l.day,count(*) as row_count,count(distinct l.id) as distinct_count,
   jsonb_agg(to_jsonb(l) order by l.id) as entries,
   md5(string_agg(to_jsonb(l)::text,'|' order by l.id)) as source_hash,
   coalesce(sum(case when l.method='cash' and not l.deposit_applied and l.direction='in' then l.amount_paise
       when l.method='cash' and not l.deposit_applied and l.direction='out' then -l.amount_paise else 0 end),0)/100 as cash_delta
   from ledger l group by l.day
 ), close_counts as (
  select c.day,count(*) filter(where c.locked) as active_count,count(*) filter(where not c.locked) as reopened_count
   from private.owner_cash_closings c where c.property_id=p_property and c.day between p_month and last_day group by c.day
 ), pending as (
  select private.owner_ops_business_day(e.created_at) as day,count(*) as n from public.bite_folio_entries e
   where e.property_id=p_property and e.status='pending' and e.kind in('payment','advance','deposit_hold','refund','deposit_return')
    and private.owner_ops_business_day(e.created_at) between p_month and last_day group by 1
 ), legacy as (
  select z.day,count(*) as n from (
   select c.shift_date as day from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date between p_month and last_day
   union all
   select c.close_date as day from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id
    where o.property_id=p_property and c.close_date between p_month and last_day
  )z group by z.day
 ), comparisons as (
  select dt.day,coalesce(l.row_count,0) as row_count,coalesce(l.row_count,0)<>coalesce(l.distinct_count,0) as duplicate_source_ids,
   coalesce(cc.active_count,0) as active_count,coalesce(cc.reopened_count,0) as reopened_count,
   case when c.id is null then null else c.snapshot is not distinct from coalesce(l.entries,'[]'::jsonb) end as snapshot_matches,
   case when c.id is null then null else c.source_hash is not distinct from coalesce(l.source_hash,md5('')) end as hash_matches,
   case when c.id is null then null else c.expected_cash is not distinct from c.opening_cash+coalesce(l.cash_delta,0)
    and c.difference is not distinct from c.counted_cash-c.expected_cash end as arithmetic_matches,
   case when c.id is null then null else c.difference<>0 end as has_variance,
   coalesce(p.n,0) as pending_receipts,coalesce(g.n,0) as legacy_records
  from dates dt left join current_rows l on l.day=dt.day left join close_counts cc on cc.day=dt.day
   left join lateral(select c.* from private.owner_cash_closings c where c.property_id=p_property and c.day=dt.day and c.locked
    order by c.created_at desc,c.id limit 1)c on true
   left join pending p on p.day=dt.day left join legacy g on g.day=dt.day
 ), classified as (
  select q.*,case when q.active_count>1 or q.duplicate_source_ids then 'ambiguous'
   when q.active_count=0 and q.reopened_count>0 then 'reopened'
   when q.active_count=0 then 'missing'
   when q.snapshot_matches is not true or q.hash_matches is not true or q.arithmetic_matches is not true then 'changed'
   else 'consistent' end as status from comparisons q
 )
 select jsonb_build_object('version',1,'property_id',p_property,'month',p_month,'days',count(*),
  'consistent_days',count(*) filter(where status='consistent'),'changed_days',count(*) filter(where status='changed'),
  'missing_days',count(*) filter(where status='missing'),'reopened_days',count(*) filter(where status='reopened'),
  'ambiguous_days',count(*) filter(where status='ambiguous'),'variance_days',count(*) filter(where has_variance),
  'pending_receipt_days',count(*) filter(where pending_receipts>0),'legacy_record_days',count(*) filter(where legacy_records>0),
  'rows',jsonb_agg(to_jsonb(classified) order by day),'review_only',true,'month_lock_available',false)
 into out from classified;
 return out;
end
$fn$;
revoke all on function private.owner_month_cash_integrity(uuid,uuid,date) from public,anon,authenticated;
grant execute on function private.owner_month_cash_integrity(uuid,uuid,date) to authenticated;
create or replace function public.owner_month_cash_integrity(p_property uuid,p_restaurant uuid,p_month date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.owner_month_cash_integrity(p_property,p_restaurant,p_month)
$$;
revoke all on function public.owner_month_cash_integrity(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.owner_month_cash_integrity(uuid,uuid,date) to authenticated;

-- Disposable-tested candidate, NOT a production migration.
-- Correct a wrongly recorded Professional salary/advance payment, not a real refund.

create table private.owner_staff_payment_corrections(
 request_id uuid primary key,property_id uuid not null,restaurant_id uuid not null,
 employee_id uuid not null,original_payment_id uuid not null unique,replacement_payment_id uuid unique,
 kind text not null check(kind in('edit','void')),reason text not null,
 before_record jsonb not null,after_record jsonb,actor_id uuid not null,created_at timestamptz not null default now()
);
alter table private.owner_staff_payment_corrections enable row level security;
revoke all on private.owner_staff_payment_corrections from public,anon,authenticated;

create or replace function private.owner_staff_payment_scope(p_property uuid,p_restaurant uuid)
returns boolean language sql stable set search_path='' as $fn$
 select auth.uid() is not null and p_restaurant is not null and private.bite_property_role(p_property)='owner'
  and exists(select 1 from public.restaurant_members x where x.restaurant_id=p_restaurant and x.user_id=auth.uid() and x.role='owner')
  and exists(select 1 from public.bite_property_outlets x where x.property_id=p_property and x.restaurant_id=p_restaurant)
  and not exists(select 1 from public.bite_property_outlets x where x.restaurant_id=p_restaurant and x.property_id<>p_property)
$fn$;
revoke all on function private.owner_staff_payment_scope(uuid,uuid) from public,anon,authenticated;

create or replace function private.owner_staff_payment_period_eligible(p_restaurant uuid,p_employee uuid,p_month date,p_type text,p_day date,p_created timestamptz)
returns boolean language sql stable set search_path='' as $fn$
 select case when p_type='Salary' then exists(
  select 1 from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant
   and c.employee_id=p_employee and c.period_month=p_month and c.owner_recalled_at is null
   and p_created>c.approved_at)
 when p_type='Advance' then
  not exists(select 1 from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant
   and c.employee_id=p_employee and c.owner_recalled_at is null
   and (c.period_month=p_month or (c.period_month+interval '1 month')::date>p_day))
  and not exists(select 1 from private.owner_payroll_drafts d join private.owner_payroll_draft_lines l on l.draft_id=d.id
   where d.restaurant_id=p_restaurant and l.employee_id=p_employee
   and (d.month=p_month or (d.month+interval '1 month')::date>p_day))
 else false end
$fn$;
revoke all on function private.owner_staff_payment_period_eligible(uuid,uuid,date,text,date,timestamptz) from public,anon,authenticated;

create or replace function private.owner_staff_payment_snapshot(p_property uuid,p_restaurant uuid,p_id uuid)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare ep public.restaurant_employee_payments; proof boolean;
begin
 select * into ep from public.restaurant_employee_payments x where x.id=p_id and x.restaurant_id=p_restaurant
  and x.period_month is not null and x.period_month=date_trunc('month',x.period_month)::date
  and x.payment_type in('Salary','Advance') and x.payment_method in('Cash','UPI','Card','Bank Transfer');
 if not found then return null;end if;
 select exists(select 1 from private.owner_operation_requests q where q.request_id=ep.id
   and q.property_id=p_property and q.restaurant_id=p_restaurant
   and ((q.action=case when ep.payment_type='Salary' then 'salary_payment' else 'staff_advance' end and q.result->>'id'=ep.id::text)
     or (q.action='staff_payment_correct' and q.result->>'replacementId'=ep.id::text))) into proof;
 if not proof or not coalesce(private.owner_staff_payment_period_eligible(p_restaurant,ep.employee_id,ep.period_month,ep.payment_type,ep.payment_date,ep.created_at),false)
   or not coalesce(private.owner_manual_cashbook_day_open(p_property,ep.payment_date),false) then return null;end if;
 return to_jsonb(ep);
end
$fn$;
revoke all on function private.owner_staff_payment_snapshot(uuid,uuid,uuid) from public,anon,authenticated;

do $patch$
declare f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text;t text;a text;z text;
begin
 if f is null or w is null then raise exception 'Required Owner operations functions missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$when p_action in('payroll_prepare','payroll_line','payroll_approve','payroll_recall','staff_advance','salary_payment')then 'payroll'$a$;
 z:=$z$when p_action in('payroll_prepare','payroll_line','payroll_approve','payroll_recall','staff_advance','salary_payment','staff_payment_correct')then 'payroll'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Staff payment permission anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action='staff_payment_correct' and (rights->>'finance' is distinct from 'true' or not coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false)) then
  raise exception 'Current property and outlet owner required for staff payment correction' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Staff payment authorization anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ elsif p_action in('staff_advance','salary_payment')then$a$;
 z:=$z$ elsif p_action='staff_payment_correct' then
  declare ep public.restaurant_employee_payments; candidate jsonb;new_row jsonb;
   correction text:=p_payload->>'correctionKind';new_day date;lock_day date;new_amount numeric;new_reference text;replacement uuid;
  begin
   if id is null or correction is null or correction not in('edit','void') or p_payload->>'reviewed' is distinct from 'on'
    or p_payload->>'mistakenRecord' is distinct from 'on' or length(notes) not between 8 and 500 then
    raise exception 'Confirm an incorrect staff payment record and enter a clear correction reason' using errcode='22023';end if;
   -- Match the payroll approval and insert lock order: property, employee, then payment.
   select x.employee_id into eid from public.restaurant_employee_payments x where x.id=id and x.restaurant_id=p_restaurant;
   if not found then raise exception 'Current staff payment unavailable' using errcode='22023';end if;
   perform 1 from public.restaurant_employees x where x.id=eid and x.restaurant_id=p_restaurant for update;
   if not found then raise exception 'Current employee unavailable' using errcode='42501';end if;
   select * into ep from public.restaurant_employee_payments x where x.id=id and x.restaurant_id=p_restaurant and x.employee_id=eid for update;
   if not found then raise exception 'Current staff payment unavailable' using errcode='22023';end if;
   candidate:=private.owner_staff_payment_snapshot(p_property,p_restaurant,id);
   if candidate is null then raise exception 'Staff payment is legacy, approved advance, draft-linked, closed or not eligible' using errcode='23514';end if;
   if p_payload->>'expectedVersion' is distinct from md5(candidate::text) then raise exception 'Staff payment changed; reload the current record' using errcode='22023';end if;
   new_day:=ep.payment_date;
   if correction='edit' then
    new_day:=nullif(p_payload->>'day','')::date;new_amount:=private.owner_ops_amount(p_payload,'amount');new_reference:=btrim(coalesce(p_payload->>'reference',''));
    if new_day is null or method is null or length(new_reference) not between 3 and 250 then raise exception 'Enter actual corrected payment details' using errcode='22023';end if;
    if not coalesce(private.owner_staff_payment_period_eligible(p_restaurant,eid,ep.period_month,ep.payment_type,new_day,ep.created_at),false) then
     raise exception 'Corrected advance date would affect an approved or prepared salary month' using errcode='23514';end if;
   end if;
   for lock_day in select distinct x from unnest(array[ep.payment_date,new_day]) x order by x loop
    perform private.owner_ops_assert_open_day(p_property,lock_day);
    if not coalesce(private.owner_manual_cashbook_day_open(p_property,lock_day),false) then
     raise exception 'Staff correction requires open business days' using errcode='23514';end if;
   end loop;
   if not coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false)
     or candidate is distinct from private.owner_staff_payment_snapshot(p_property,p_restaurant,id) then
    raise exception 'Staff payment or permission changed' using errcode='23514';end if;
   insert into private.owner_staff_payment_corrections(request_id,property_id,restaurant_id,employee_id,original_payment_id,kind,reason,before_record,actor_id)
    values(p_request,p_property,p_restaurant,eid,id,correction,notes,candidate,auth.uid());
   delete from public.restaurant_employee_payments x where x.id=id and x.restaurant_id=p_restaurant;
   if not found then raise exception 'Original staff payment retirement not confirmed';end if;
   if correction='edit' then
    -- Canonical INSERT invokes the existing approved salary payment cap; a failed
    -- insertion rolls back the original deletion and archive atomically.
    insert into public.restaurant_employee_payments(id,restaurant_id,employee_id,payment_date,period_month,payment_type,amount,payment_method,reference,notes,created_by)
     values(p_request,p_restaurant,eid,new_day,ep.period_month,ep.payment_type,new_amount,method,new_reference,'Owner Professional corrected erroneous record',auth.uid())
     returning restaurant_employee_payments.id,to_jsonb(restaurant_employee_payments.*) into replacement,new_row;
    if replacement is null then raise exception 'Replacement staff payment not confirmed';end if;
   end if;
   update private.owner_staff_payment_corrections x set replacement_payment_id=replacement,after_record=new_row where x.request_id=p_request;
   before_value:=candidate;after_value:=coalesce(new_row,jsonb_build_object('voided',true));
   result:=jsonb_build_object('id',id,'replacementId',replacement,'correctionKind',correction,'ledger_changed',true,'payment_changed',false,'original_retained',true);
  end;
 elsif p_action in('staff_advance','salary_payment')then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Staff payment command anchor changed';end if;execute replace(s,a,z);
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if rights->>'finance'='true' and rights->>'payroll'='true' and coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false) then
  out:=out||jsonb_build_object('staffPaymentCorrectionVersion',1,'staffPaymentCorrectionRows',coalesce((
   select jsonb_agg(jsonb_build_object('id',ep.id,'staffId',ep.employee_id,'month',to_char(ep.period_month,'YYYY-MM'),
    'day',ep.payment_date,'kind',ep.payment_type,'amountPaise',round(ep.amount*100),'method',ep.payment_method,'reference',ep.reference,'version',md5(snap.value::text)) order by ep.payment_date,ep.id)
   from public.restaurant_employee_payments ep
   cross join lateral (select private.owner_staff_payment_snapshot(p_property,p_restaurant,ep.id) value) snap
   where ep.restaurant_id=p_restaurant and (ep.payment_type='Advance' or (ep.payment_type='Salary' and ep.period_month=m)) and snap.value is not null
  ),'[]'::jsonb));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Staff payment workspace anchor changed';end if;execute replace(t,a,z);
end
$patch$;

-- Apply only after reviewed migration/recovery approval.

-- Review-only candidate P120/P123. Not in migrations; NEVER apply before P140 recovery.
-- Preserve cancelled leave history and existing permission/recorded-by guards.
create extension if not exists btree_gist with schema extensions;
set local search_path=pg_catalog,extensions,public;
alter table public.restaurant_employee_leaves
 add constraint bite_approved_leave_no_overlap
 exclude using gist (restaurant_id with =,employee_id with =,daterange(start_date,end_date,'[]') with &&)
 where (status='Approved' and owner_cancelled_at is null);

-- Existing caller RLS/permissions remain authoritative. Private trigger definer
-- can see approved payroll without granting staff access to amounts.
-- Employee row lock is shared by existing payroll approve/recall commands.
create function private.bite_guard_approved_attendance() returns trigger
language plpgsql security definer set search_path='' as $fn$
declare r uuid; e uuid; d date;
begin
 if auth.uid() is null then raise exception 'Authenticated attendance actor required' using errcode='42501'; end if;
 if tg_op='UPDATE' and (new.restaurant_id is distinct from old.restaurant_id
   or new.employee_id is distinct from old.employee_id or new.attendance_date is distinct from old.attendance_date) then
  raise exception 'Attendance identity cannot be reassigned' using errcode='23514';
 end if;
 if tg_op='DELETE' then r:=old.restaurant_id;e:=old.employee_id;d:=old.attendance_date;
 else r:=new.restaurant_id;e:=new.employee_id;d:=new.attendance_date;end if;
 perform 1 from public.restaurant_employees x where x.id=e and x.restaurant_id=r for update;
 if not found then raise exception 'Employee scope invalid' using errcode='42501';end if;
 if exists(select 1 from public.restaurant_employee_salary_closings c
  where c.restaurant_id=r and c.employee_id=e and c.period_month=date_trunc('month',d)::date and c.owner_recalled_at is null) then
  raise exception 'Attendance locked by approved salary. Owner must review existing payroll recall/correction workflow first.' using errcode='23514';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;
$fn$;
revoke all on function private.bite_guard_approved_attendance() from public,anon,authenticated;
create trigger zz_bite_approved_attendance_guard
 before insert or update or delete on public.restaurant_employee_attendance
 for each row execute function private.bite_guard_approved_attendance();
-- Approved leave is part of the reviewed salary basis too. Keep pending
-- requests and declines available, but serialize any effective approval,
-- cancellation, date/type correction or deletion with salary approval.
-- Existing tenant/permission triggers still apply; no salary details returned.
create function private.bite_guard_approved_leave_payroll() returns trigger
language plpgsql security definer set search_path='' as $fn$
declare r uuid; e uuid; old_from date; old_to date; new_from date; new_to date;
begin
 if tg_op='UPDATE' and (new.restaurant_id is distinct from old.restaurant_id
  or new.employee_id is distinct from old.employee_id) then
  raise exception 'Leave identity cannot be reassigned' using errcode='23514';
 end if;
 if tg_op<>'INSERT' then
  if old.status='Approved' and old.owner_cancelled_at is null then
   old_from:=old.start_date;old_to:=old.end_date;
  end if;
 end if;
 if tg_op<>'DELETE' then
  if new.status='Approved' and new.owner_cancelled_at is null then
   new_from:=new.start_date;new_to:=new.end_date;
  end if;
 end if;
 if old_from is null and new_from is null then
  if tg_op='DELETE' then return old;end if;return new;
 end if;
 if auth.uid() is null then raise exception 'Authenticated leave actor required' using errcode='42501';end if;
 if tg_op='DELETE' then r:=old.restaurant_id;e:=old.employee_id;
 else r:=new.restaurant_id;e:=new.employee_id;end if;
 perform 1 from public.restaurant_employees x where x.id=e and x.restaurant_id=r for update;
 if not found then raise exception 'Employee scope invalid' using errcode='42501';end if;
 if exists(select 1 from public.restaurant_employee_salary_closings c
  where c.restaurant_id=r and c.employee_id=e and c.owner_recalled_at is null
   and ((old_from is not null and old_from<(c.period_month+interval '1 month')::date and old_to>=c.period_month)
     or (new_from is not null and new_from<(c.period_month+interval '1 month')::date and new_to>=c.period_month))) then
  raise exception 'Leave locked by approved salary. Owner must review existing payroll recall/correction workflow first.' using errcode='23514';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;
$fn$;
revoke all on function private.bite_guard_approved_leave_payroll() from public,anon,authenticated;
create trigger zz_bite_approved_leave_payroll_guard
 before insert or update or delete on public.restaurant_employee_leaves
 for each row execute function private.bite_guard_approved_leave_payroll();

-- Keep the original recorder immutable on Professional corrections. The existing
-- private.owner_attendance_history insert retains the actual correction actor.
do $patch$
declare f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');s text;a text:='notes=excluded.notes,recorded_by=excluded.recorded_by,updated_at=now()';b text:='notes=excluded.notes,updated_at=now()';
begin
 if f is null then raise exception 'Required owner_operations_command missing';end if;
 s:=pg_get_functiondef(f);
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Attendance recorder compatibility anchor changed';end if;
 execute replace(s,a,b);
end $patch$;
-- P120 paid payroll recalculation preflight (review only).
-- Depends on the staged canonical staff-payment correction scope helper.
-- Preserve the approved closing, payment identities, applied advance and all
-- cash closing history. Never infer a refund or future deduction from overpayment.
-- Conservative eligibility: do not rewrite a reviewed cash day, change
-- applied advances, or rewrite a month with a later salary dependency.
-- Excess payments are review-only; there is no automatic collection/refund.
create or replace function private.owner_paid_payroll_apply_blocker_v1(p_property uuid,p_restaurant uuid,p_closing uuid,p_net numeric,p_paid numeric)
returns text language plpgsql stable set search_path='' as $fn$
declare c public.restaurant_employee_salary_closings;
begin
 select * into c from public.restaurant_employee_salary_closings x where x.id=p_closing and x.restaurant_id=p_restaurant and x.owner_recalled_at is null;
 if not found then return 'closing_changed';end if;
 if p_net<p_paid then return 'excess_payment_review';end if;
 if not exists(select 1 from private.owner_payroll_draft_lines l join private.owner_payroll_drafts d on d.id=l.draft_id
  where d.restaurant_id=p_restaurant and d.month=c.period_month and d.status='approved' and l.employee_id=c.employee_id and l.closing_id=c.id and l.reviewed
   and l.earned=c.approved_gross and l.bonus=c.approved_bonus and l.deduction=c.approved_deduction and l.advance=c.advance_applied) then return 'legacy_or_changed_approval';end if;
 if exists(select 1 from public.restaurant_employee_salary_closings x where x.restaurant_id=p_restaurant and x.employee_id=c.employee_id
  and x.period_month>c.period_month and x.owner_recalled_at is null)
 or exists(select 1 from private.owner_payroll_draft_lines l join private.owner_payroll_drafts d on d.id=l.draft_id where d.restaurant_id=p_restaurant and d.month>c.period_month and l.employee_id=c.employee_id) then return 'later_payroll_dependency';end if;
 if exists(select 1 from generate_series(c.period_month,(c.period_month+interval '1 month - 1 day')::date,interval '1 day') d
  where not coalesce(private.owner_manual_cashbook_day_open(p_property,d::date),false)) then return 'closed_period_review';end if;
 return null;
end $fn$;
revoke all on function private.owner_paid_payroll_apply_blocker_v1(uuid,uuid,uuid,numeric,numeric) from public,anon,authenticated;

create or replace function private.owner_paid_payroll_review_v1(
 p_property uuid,p_restaurant uuid,p_closing uuid,
 p_gross_paise bigint,p_bonus_paise bigint,p_deduction_paise bigint
) returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare c public.restaurant_employee_salary_closings; rights jsonb;
 paid numeric; applied numeric; original_net numeric; proposed_net numeric;
 source_rows jsonb; bad bigint; paid_count bigint; apply_blocker text; today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if auth.uid() is null or not coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false) then
  raise exception 'Current property and outlet owner required for paid payroll review' using errcode='42501';end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if rights->>'finance' is distinct from 'true' or rights->>'payroll' is distinct from 'true' then
  raise exception 'Payroll and finance review permission required' using errcode='42501';end if;
 if p_closing is null or p_gross_paise is null or p_bonus_paise is null or p_deduction_paise is null
  or least(p_gross_paise,p_bonus_paise,p_deduction_paise)<0
  or greatest(p_gross_paise,p_bonus_paise,p_deduction_paise)>9999999999 then
  raise exception 'Enter nonnegative reviewed payroll values in integer paise' using errcode='22023';end if;
 select * into c from public.restaurant_employee_salary_closings x
  where x.id=p_closing and x.restaurant_id=p_restaurant and x.owner_recalled_at is null;
 if not found or c.period_month>=date_trunc('month',today)::date then
  raise exception 'Current completed approved salary unavailable' using errcode='22023';end if;
 if exists(select 1 from public.restaurant_employee_payments x where x.restaurant_id=p_restaurant
  and x.employee_id=c.employee_id and x.payment_type in('Salary','Bonus') and x.period_month is null) then
  raise exception 'Review unassigned salary or bonus payments first' using errcode='22023';end if;
 select coalesce(sum(x.amount*100),0),count(*),
  count(*) filter(where x.amount is null or x.amount<=0 or x.amount<>round(x.amount,2) or x.payment_date>today or x.payment_date is null),
  coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb)
 into paid,paid_count,bad,source_rows from public.restaurant_employee_payments x
 where x.restaurant_id=p_restaurant and x.employee_id=c.employee_id
 and x.payment_type in('Salary','Bonus') and x.period_month=c.period_month;
 if bad>0 or paid>9007199254740991 then raise exception 'Review invalid or future recorded payment evidence first' using errcode='22023';end if;
 if paid_count=0 or paid<=0 then raise exception 'Use the existing unpaid payroll recall workflow' using errcode='22023';end if;
 applied:=c.advance_applied*100;
 original_net:=(c.approved_gross+c.approved_bonus-c.approved_deduction)*100-applied;
 proposed_net:=p_gross_paise::numeric+p_bonus_paise::numeric-p_deduction_paise::numeric-applied;
 if applied<0 or original_net<0 or original_net>9007199254740991 or proposed_net<0 then
  raise exception 'Review deductions and already applied advances; they cannot exceed earnings' using errcode='22023';end if;
 apply_blocker:=private.owner_paid_payroll_apply_blocker_v1(p_property,p_restaurant,c.id,proposed_net,paid);
 if proposed_net=original_net and p_gross_paise=c.approved_gross*100 and p_bonus_paise=c.approved_bonus*100 and p_deduction_paise=c.approved_deduction*100 then apply_blocker:='no_change';end if;
 return jsonb_build_object('version',1,'basis','paid_payroll_review_only','closing_id',c.id,
  'employee_id',c.employee_id,'period_month',c.period_month,
  'source_version',md5(to_jsonb(c)::text||'|'||source_rows::text),
  'original_gross_paise',trunc(c.approved_gross*100)::text,'original_bonus_paise',trunc(c.approved_bonus*100)::text,
  'original_deduction_paise',trunc(c.approved_deduction*100)::text,'advance_applied_paise',trunc(applied)::text,
  'recorded_paid_paise',trunc(paid)::text,'recorded_payment_count',paid_count,
  'original_net_paise',trunc(original_net)::text,'original_due_paise',trunc(greatest(original_net-paid,0))::text,
  'original_excess_paise',trunc(greatest(paid-original_net,0))::text,
  'proposed_gross_paise',p_gross_paise::text,'proposed_bonus_paise',p_bonus_paise::text,'proposed_deduction_paise',p_deduction_paise::text,
  'proposed_net_paise',trunc(proposed_net)::text,'proposed_due_paise',trunc(greatest(proposed_net-paid,0))::text,
  'proposed_excess_paise',trunc(greatest(paid-proposed_net,0))::text,'net_change_paise',trunc(proposed_net-original_net)::text,
  'requires_overpayment_review',paid>proposed_net,'approval_changed',false,'payment_changed',false,
  'bank_reconciled',false,'apply_available',apply_blocker is null,'apply_blocker',apply_blocker);
end $fn$;
create or replace function public.owner_paid_payroll_review_v1(
 p_property uuid,p_restaurant uuid,p_closing uuid,p_gross_paise bigint,p_bonus_paise bigint,p_deduction_paise bigint
) returns jsonb language sql stable security definer set search_path='' as $fn$
 select private.owner_paid_payroll_review_v1(p_property,p_restaurant,p_closing,p_gross_paise,p_bonus_paise,p_deduction_paise)
$fn$;
revoke all on function private.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint),public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint) to authenticated;

-- Extend the existing operation journal, audit and request-recovery contract.
-- One canonical replacement approval; no new cash movement, no changes to
-- payment rows. Blocked/excess cases can only record an explicit review.
do $patch$
declare f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text;t text;a text;z text;
begin
 if f is null or w is null then raise exception 'Required operations API missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$'staff_advance','salary_payment','staff_payment_correct')then 'payroll'$a$;
 z:=$z$'staff_advance','salary_payment','staff_payment_correct','paid_payroll_adjustment')then 'payroll'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid payroll permission anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action='paid_payroll_adjustment' and (rights->>'finance' is distinct from 'true' or rights->>'payroll' is distinct from 'true'
 or not coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false)) then
  raise exception 'Current property and outlet owner required for paid payroll adjustment' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid payroll auth anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ elsif p_action='staff_payment_correct' then$a$;
 z:=$z$ elsif p_action='paid_payroll_adjustment' then
  declare c public.restaurant_employee_salary_closings; reviewed jsonb; before_draft private.owner_payroll_drafts;
   before_line private.owner_payroll_draft_lines; next_id uuid; mode text:=p_payload->>'decision'; gross_p bigint;bonus_p bigint;deduction_p bigint;
   avail numeric;advance_total numeric;used numeric;actual_paid numeric;month_day date;
  begin
   if id is null or mode is null or mode not in('record_review','apply_open') or p_payload->>'reviewed' is distinct from 'on'
    or length(notes) not between 8 and 500
    or coalesce(p_payload->>'grossPaise','')!~'^(0|[1-9][0-9]{0,9})$'
    or coalesce(p_payload->>'bonusPaise','')!~'^(0|[1-9][0-9]{0,9})$'
    or coalesce(p_payload->>'deductionPaise','')!~'^(0|[1-9][0-9]{0,9})$' then
    raise exception 'Reviewed payroll adjustment, exact paise and reason required' using errcode='22023';end if;
   gross_p:=(p_payload->>'grossPaise')::bigint;bonus_p:=(p_payload->>'bonusPaise')::bigint;deduction_p:=(p_payload->>'deductionPaise')::bigint;
   select * into c from public.restaurant_employee_salary_closings x where x.id=id and x.restaurant_id=p_restaurant and x.owner_recalled_at is null;
   if not found then raise exception 'Current approved salary unavailable' using errcode='40001';end if;
   -- Same lock order as Professional salary approval: property, draft, employee.
   select * into before_draft from private.owner_payroll_drafts d where d.restaurant_id=p_restaurant and d.month=c.period_month for update;
   perform 1 from public.restaurant_employees x where x.id=c.employee_id and x.restaurant_id=p_restaurant for update;
   if not found then raise exception 'Current employee unavailable' using errcode='42501';end if;
   select * into c from public.restaurant_employee_salary_closings x where x.id=id and x.restaurant_id=p_restaurant and x.owner_recalled_at is null for update;
   if not found then raise exception 'Current approved salary changed' using errcode='40001';end if;
   reviewed:=private.owner_paid_payroll_review_v1(p_property,p_restaurant,id,gross_p,bonus_p,deduction_p);
   if p_payload->>'sourceVersion' is distinct from reviewed->>'source_version' then raise exception 'Paid payroll sources changed; review again' using errcode='40001';end if;
   before_value:=to_jsonb(c);
   if mode='apply_open' then
    if reviewed->>'apply_available' is distinct from 'true' then raise exception 'Adjustment blocked: %',reviewed->>'apply_blocker' using errcode='23514';end if;
    -- Recheck day gates under the existing property lock. No historical cash
    -- closing is reopened by this command; no cash posting is performed.
    for month_day in select d::date from generate_series(c.period_month,(c.period_month+interval '1 month - 1 day')::date,interval '1 day') d loop
     perform private.owner_ops_assert_open_day(p_property,month_day);
     if not coalesce(private.owner_manual_cashbook_day_open(p_property,month_day),false) then raise exception 'Closed payroll period requires review' using errcode='23514';end if;
    end loop;
    select * into before_line from private.owner_payroll_draft_lines l where l.draft_id=before_draft.id and l.employee_id=c.employee_id and l.closing_id=c.id for update;
    if not found then raise exception 'Current payroll line changed' using errcode='40001';end if;
    actual_paid:=(reviewed->>'recorded_paid_paise')::numeric/100;
    select coalesce(sum(x.amount),0) into advance_total from public.restaurant_employee_payments x where x.restaurant_id=p_restaurant and x.employee_id=c.employee_id and x.payment_type='Advance'
      and x.payment_date<(c.period_month+interval '1 month')::date and x.payment_date<=(now() at time zone 'Asia/Kolkata')::date;
    select coalesce(sum(x.advance_applied),0) into used from public.restaurant_employee_salary_closings x where x.restaurant_id=p_restaurant and x.employee_id=c.employee_id and x.owner_recalled_at is null and x.id<>c.id;
    avail:=greatest(advance_total-used,0);
    if c.advance_applied>avail then raise exception 'Applied advance evidence changed; review first' using errcode='23514';end if;
    -- Original amounts and payment identities remain immutable; retire only
    -- the active authority and use the existing canonical closing function.
    update public.restaurant_employee_salary_closings x set owner_recalled_at=clock_timestamp(),owner_recalled_by=auth.uid(),owner_recall_reason=notes where x.id=c.id and x.owner_recalled_at is null;
    next_id:=public.owner_close_employee_salary_month(p_restaurant,c.employee_id,c.period_month,gross_p::numeric/100,bonus_p::numeric/100,deduction_p::numeric/100,c.advance_applied,actual_paid,avail,p_request,notes);
    if next_id is null or next_id=c.id then raise exception 'Canonical replacement approval not confirmed';end if;
    update private.owner_payroll_draft_lines l set closing_id=next_id,earned=gross_p::numeric/100,bonus=bonus_p::numeric/100,deduction=deduction_p::numeric/100,expected_paid=actual_paid,expected_available=avail,note=notes,reviewed=true where l.draft_id=before_draft.id and l.employee_id=c.employee_id;
    update private.owner_payroll_drafts d set updated_at=clock_timestamp() where d.id=before_draft.id;
    insert into private.owner_payroll_recall_events(draft_id,closing_id,restaurant_id,reason,request_id,actor_id)
     values(before_draft.id,c.id,p_restaurant,notes,p_request,auth.uid());
   end if;
   result:=jsonb_build_object('id',c.id,'request_id',p_request,'decision',mode,'month',to_char(c.period_month,'YYYY-MM'),
    'employee_id',c.employee_id,'new_closing_id',next_id,'approval_changed',next_id is not null,'payment_changed',false,
    'cash_changed',false,'original_retained',true,'review',reviewed,'reason',notes,'status',case when next_id is null then 'review_recorded_not_applied' else 'approved_replacement' end);
   after_value:=result;
  end;
 elsif p_action='staff_payment_correct' then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid payroll command anchor changed';end if;execute replace(s,a,z);
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if rights->>'finance'='true' and rights->>'payroll'='true' and coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false) then
  out:=out||jsonb_build_object('paidPayrollAdjustmentVersion',1,'paidPayrollAdjustmentRows',coalesce((
   select jsonb_agg(jsonb_build_object('id',c.id,'staffId',c.employee_id,'month',to_char(c.period_month,'YYYY-MM'),'grossPaise',round(c.approved_gross*100),'bonusPaise',round(c.approved_bonus*100),'deductionPaise',round(c.approved_deduction*100)) order by c.employee_id)
   from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant and c.period_month=m and c.owner_recalled_at is null
   and exists(select 1 from public.restaurant_employee_payments ep where ep.restaurant_id=p_restaurant and ep.employee_id=c.employee_id and ep.period_month=c.period_month and ep.payment_type in('Salary','Bonus') and ep.amount>0)
  ),'[]'::jsonb),'paidPayrollAdjustmentHistory',coalesce((
   select jsonb_agg(q.result order by q.created_at desc,q.request_id) from (select x.result,x.created_at,x.request_id from private.owner_operation_requests x where x.property_id=p_property and x.restaurant_id=p_restaurant and x.action='paid_payroll_adjustment' and x.result->>'month'=to_char(m,'YYYY-MM') order by x.created_at desc,x.request_id limit 100) q
  ),'[]'::jsonb));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Paid payroll workspace anchor changed';end if;execute replace(t,a,z);
end $patch$;

-- Candidate only: apply after recovery and exact-head integration approval.
-- Preserve canonical payment rows, cash closing hashes, existing RPC ACL and authorization.

do $patch$
declare
  target regprocedure := 'public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)'::regprocedure;
  original text := pg_get_functiondef(target);
  anchor text := $old$'customerId',l.customer_id)order by l.day desc,l.id)$old$;
  replacement text := $new$'customerId',l.customer_id,'workspace',(
    select b.workspace
    from private.owner_expense_allocations a
    join private.owner_expense_bills b on b.id=a.bill_id
    where a.property_expense_id=case when l.kind='expense' and l.id='property-expense:'||l.ref then l.ref::uuid end
      and b.property_id=p_property
  ))order by l.day desc,l.id)$new$;
begin
  if position(replacement in original)>0 then return; end if;
  if (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 then
    raise exception 'Shared expense projection anchor drifted; review current workspace definition';
  end if;
  execute replace(original,anchor,replacement);
end
$patch$;

-- Preserve the canonical restrictive finance predicate without widening the private schema ACL.
CREATE FUNCTION bite_partner_stage_private.website_ops_finance_boundary(p_restaurant uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $scope$
 SELECT auth.uid() IS NOT NULL AND p_permission IN ('reporting','inventory')
 AND (public.is_platform_admin() OR coalesce(private.bite_restaurant_staff_can(p_restaurant,p_permission),false))
$scope$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_ops_finance_boundary(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_ops_finance_boundary(uuid,text) TO authenticated;
DO $boundary$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['order_financials','restaurant_settlements','restaurant_suppliers','restaurant_supplier_payments'] LOOP
  EXECUTE format('DROP POLICY owner_ops_finance_boundary ON public.%I',t);
  EXECUTE format('CREATE POLICY owner_ops_finance_boundary ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING (bite_partner_stage_private.website_ops_finance_boundary(restaurant_id,%L))',t,CASE WHEN t='restaurant_suppliers' THEN 'inventory' ELSE 'reporting' END);
 END LOOP;
END $boundary$;
-- Hold the new private receipt bucket; retain the eight existing guest-document policies.
DROP POLICY owner_ops_receipt_insert ON storage.objects;
DROP POLICY owner_ops_receipt_read ON storage.objects;
CREATE POLICY website_ops_receipts_hold ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated
 USING (bucket_id<>'bite-owner-receipts') WITH CHECK (bucket_id<>'bite-owner-receipts');
DO $lock$
DECLARE f record;t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['public.restaurant_inventory_items','public.restaurant_purchase_items','public.restaurant_stock_movements','public.restaurant_employee_attendance','public.restaurant_employee_leaves','public.restaurant_employee_salary_closings','private.owner_operation_requests','private.owner_expense_bills','private.owner_expense_allocations','private.owner_purchase_receipts','private.owner_purchase_receipt_lines','private.owner_stock_reviews','private.owner_recipes','private.owner_recipe_uses','private.owner_recipe_use_movements','private.owner_attendance_history','private.owner_payroll_drafts','private.owner_payroll_draft_lines','private.owner_settlement_reviews','private.owner_report_presets','private.owner_cash_closings','private.owner_cash_reopen_events','private.owner_payroll_recall_events','private.owner_expense_attachments','private.owner_recipe_write_authorizations','private.owner_legacy_cash_reopens','private.owner_legacy_cash_reopen_sources','private.owner_history_reference_corrections','private.owner_expense_payment_corrections','private.owner_staff_payment_corrections']::text[] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['public.restaurant_customer_ledger','public.restaurant_customer_balances']::text[] LOOP
  EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
 FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname=ANY(ARRAY['public.normalize_indian_phone','public.record_restaurant_supplier_payment','public.record_restaurant_khata_receipt','public.guard_restaurant_order_payment','public.guard_restaurant_order_refund','public.replace_unpaid_pos_order','public.void_unpaid_pos_order','public.close_restaurant_cashbook_day','public.guard_inventory_item_identity','public.set_inventory_item_updated_at','public.guard_purchase_item_inventory_link','public.guard_restaurant_stock_movement','public.create_pos_order_with_balance_action','private.owner_ops_business_day','public.record_purchase_item_stock_movement','public.owner_close_employee_salary_month','public.guard_closed_employee_salary_payment','public.guard_purchase_with_stock_postings','private.owner_ops_purchase_line_guard','private.owner_ops_allocated_expense_guard','private.owner_ops_access','private.owner_ops_assert_open_day','private.owner_ops_cash_guard','private.owner_ops_receipt_allowed','private.owner_ops_amount','private.owner_ops_method','private.owner_ops_stock_quantity','private.owner_ops_recipe_write_allowed','private.owner_apply_recipe_use','private.owner_consume_recipe_order','private.owner_ops_ledger','private.owner_ops_expense_pay','public.owner_operations_command','public.owner_operations_workspace','public.owner_operations_request_status','private.owner_legacy_cash_unreleased','private.owner_legacy_cash_lock_active','private.owner_legacy_cash_sources','private.owner_legacy_cash_can_reopen','private.owner_cash_lock_days','private.owner_cash_source_lock_guard','private.owner_legacy_cash_snapshot_immutable','private.owner_legacy_cash_audit_immutable','private.owner_legacy_cash_reopen','private.owner_cash_closing_version_guard','private.owner_legacy_close_insert_guard','private.owner_cash_lock_legacy_outlet','private.owner_expense_delete_allowed','private.bite_history_reference_insert_guard','private.bite_history_reference_owner','private.bite_historical_reference_correction','public.bite_historical_reference_correction','private.owner_manual_cashbook_scope','private.owner_manual_cashbook_day_open','private.owner_manual_cashbook_rows','private.owner_expense_payment_correction_snapshot','private.owner_expense_payment_correction_rows','private.owner_accounting_review','public.owner_accounting_review','private.owner_month_cash_integrity','public.owner_month_cash_integrity','private.owner_staff_payment_scope','private.owner_staff_payment_period_eligible','private.owner_staff_payment_snapshot','private.bite_guard_approved_attendance','private.bite_guard_approved_leave_payroll','private.owner_paid_payroll_apply_blocker_v1','private.owner_paid_payroll_review_v1','public.owner_paid_payroll_review_v1']::text[]) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.sig);
 END LOOP;
END $lock$;
DO $post$
DECLARE t text;r text;f record;n bigint;
BEGIN
 IF (SELECT orders_digest FROM pg_temp.bite_ops_preserve_qa) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o)
 OR (SELECT financial_digest FROM pg_temp.bite_ops_preserve_qa) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.order_financials o)
 OR (SELECT user_count FROM pg_temp.bite_ops_preserve_qa)<>(SELECT count(*) FROM auth.users)
 OR has_schema_privilege('authenticated','private','USAGE')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects')<>9
 OR NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='bite-owner-receipts' AND NOT public)
 OR (SELECT count(DISTINCT n.nspname||'.'||p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname=ANY(ARRAY['public.normalize_indian_phone','public.record_restaurant_supplier_payment','public.record_restaurant_khata_receipt','public.guard_restaurant_order_payment','public.guard_restaurant_order_refund','public.replace_unpaid_pos_order','public.void_unpaid_pos_order','public.close_restaurant_cashbook_day','public.guard_inventory_item_identity','public.set_inventory_item_updated_at','public.guard_purchase_item_inventory_link','public.guard_restaurant_stock_movement','public.create_pos_order_with_balance_action','private.owner_ops_business_day','public.record_purchase_item_stock_movement','public.owner_close_employee_salary_month','public.guard_closed_employee_salary_payment','public.guard_purchase_with_stock_postings','private.owner_ops_purchase_line_guard','private.owner_ops_allocated_expense_guard','private.owner_ops_access','private.owner_ops_assert_open_day','private.owner_ops_cash_guard','private.owner_ops_receipt_allowed','private.owner_ops_amount','private.owner_ops_method','private.owner_ops_stock_quantity','private.owner_ops_recipe_write_allowed','private.owner_apply_recipe_use','private.owner_consume_recipe_order','private.owner_ops_ledger','private.owner_ops_expense_pay','public.owner_operations_command','public.owner_operations_workspace','public.owner_operations_request_status','private.owner_legacy_cash_unreleased','private.owner_legacy_cash_lock_active','private.owner_legacy_cash_sources','private.owner_legacy_cash_can_reopen','private.owner_cash_lock_days','private.owner_cash_source_lock_guard','private.owner_legacy_cash_snapshot_immutable','private.owner_legacy_cash_audit_immutable','private.owner_legacy_cash_reopen','private.owner_cash_closing_version_guard','private.owner_legacy_close_insert_guard','private.owner_cash_lock_legacy_outlet','private.owner_expense_delete_allowed','private.bite_history_reference_insert_guard','private.bite_history_reference_owner','private.bite_historical_reference_correction','public.bite_historical_reference_correction','private.owner_manual_cashbook_scope','private.owner_manual_cashbook_day_open','private.owner_manual_cashbook_rows','private.owner_expense_payment_correction_snapshot','private.owner_expense_payment_correction_rows','private.owner_accounting_review','public.owner_accounting_review','private.owner_month_cash_integrity','public.owner_month_cash_integrity','private.owner_staff_payment_scope','private.owner_staff_payment_period_eligible','private.owner_staff_payment_snapshot','private.bite_guard_approved_attendance','private.bite_guard_approved_leave_payroll','private.owner_paid_payroll_apply_blocker_v1','private.owner_paid_payroll_review_v1','public.owner_paid_payroll_review_v1']::text[]))<>69
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND policyname='owner_ops_finance_boundary' AND permissive='RESTRICTIVE')<>4
 THEN RAISE EXCEPTION 'Operations compatibility or QA preservation postcondition failed'; END IF;
 FOREACH t IN ARRAY ARRAY['public.restaurant_purchases','public.restaurant_expenses','public.restaurant_supplier_payments','public.restaurant_employees','public.restaurant_employee_payments','public.restaurant_cashbook_closings','public.bite_property_shift_closings','public.restaurant_customer_ledger_entries','public.restaurant_cashbook_manual_entries','public.bite_properties','public.bite_property_outlets','public.bite_refund_jobs','public.platform_admins','bite_partner_stage_private.website_secondary_identity','storage.objects']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Unexpected retained financial rows'; END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['public.restaurant_inventory_items','public.restaurant_purchase_items','public.restaurant_stock_movements','public.restaurant_employee_attendance','public.restaurant_employee_leaves','public.restaurant_employee_salary_closings','private.owner_operation_requests','private.owner_expense_bills','private.owner_expense_allocations','private.owner_purchase_receipts','private.owner_purchase_receipt_lines','private.owner_stock_reviews','private.owner_recipes','private.owner_recipe_uses','private.owner_recipe_use_movements','private.owner_attendance_history','private.owner_payroll_drafts','private.owner_payroll_draft_lines','private.owner_settlement_reviews','private.owner_report_presets','private.owner_cash_closings','private.owner_cash_reopen_events','private.owner_payroll_recall_events','private.owner_expense_attachments','private.owner_recipe_write_authorizations','private.owner_legacy_cash_reopens','private.owner_legacy_cash_reopen_sources','private.owner_history_reference_corrections','private.owner_expense_payment_corrections','private.owner_staff_payment_corrections']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass(t))
  OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass(t) AND NOT convalidated)
  THEN RAISE EXCEPTION 'Unexpected operations table postcondition: %',t; END IF;
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unexpected operations table access'; END IF;
  END LOOP;
 END LOOP;
 FOR f IN SELECT p.oid AS oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname=ANY(ARRAY['public.normalize_indian_phone','public.record_restaurant_supplier_payment','public.record_restaurant_khata_receipt','public.guard_restaurant_order_payment','public.guard_restaurant_order_refund','public.replace_unpaid_pos_order','public.void_unpaid_pos_order','public.close_restaurant_cashbook_day','public.guard_inventory_item_identity','public.set_inventory_item_updated_at','public.guard_purchase_item_inventory_link','public.guard_restaurant_stock_movement','public.create_pos_order_with_balance_action','private.owner_ops_business_day','public.record_purchase_item_stock_movement','public.owner_close_employee_salary_month','public.guard_closed_employee_salary_payment','public.guard_purchase_with_stock_postings','private.owner_ops_purchase_line_guard','private.owner_ops_allocated_expense_guard','private.owner_ops_access','private.owner_ops_assert_open_day','private.owner_ops_cash_guard','private.owner_ops_receipt_allowed','private.owner_ops_amount','private.owner_ops_method','private.owner_ops_stock_quantity','private.owner_ops_recipe_write_allowed','private.owner_apply_recipe_use','private.owner_consume_recipe_order','private.owner_ops_ledger','private.owner_ops_expense_pay','public.owner_operations_command','public.owner_operations_workspace','public.owner_operations_request_status','private.owner_legacy_cash_unreleased','private.owner_legacy_cash_lock_active','private.owner_legacy_cash_sources','private.owner_legacy_cash_can_reopen','private.owner_cash_lock_days','private.owner_cash_source_lock_guard','private.owner_legacy_cash_snapshot_immutable','private.owner_legacy_cash_audit_immutable','private.owner_legacy_cash_reopen','private.owner_cash_closing_version_guard','private.owner_legacy_close_insert_guard','private.owner_cash_lock_legacy_outlet','private.owner_expense_delete_allowed','private.bite_history_reference_insert_guard','private.bite_history_reference_owner','private.bite_historical_reference_correction','public.bite_historical_reference_correction','private.owner_manual_cashbook_scope','private.owner_manual_cashbook_day_open','private.owner_manual_cashbook_rows','private.owner_expense_payment_correction_snapshot','private.owner_expense_payment_correction_rows','private.owner_accounting_review','public.owner_accounting_review','private.owner_month_cash_integrity','public.owner_month_cash_integrity','private.owner_staff_payment_scope','private.owner_staff_payment_period_eligible','private.owner_staff_payment_snapshot','private.bite_guard_approved_attendance','private.bite_guard_approved_leave_payroll','private.owner_paid_payroll_apply_blocker_v1','private.owner_paid_payroll_review_v1','public.owner_paid_payroll_review_v1']::text[]) LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(r,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected operations execute access'; END IF;
  END LOOP;
 END LOOP;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
