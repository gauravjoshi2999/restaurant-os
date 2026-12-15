-- Hosted BITE Partner staging ONLY. Never production or recovery.
-- Extracts exact structural DDL for 14 absent core hospitality tables from
-- source-only fixture blob eaceb8968ad4854d5b942149193005cac267ff4c.
-- No fixture replay; no bypass of its disposable-stack guards.
-- No data/seed, active triggers, functions, grants, policies, storage or providers.
-- Do not expose these base tables until the canonical authorization and
-- compatible operations layer has been independently accepted.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL idle_in_transaction_session_timeout = '15s';
SET LOCAL search_path = pg_catalog, public;
DO $guard$
DECLARE actual text[];
BEGIN
 SELECT array_agg(c.relname::text ORDER BY c.relname::text) INTO actual
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m')
 AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e');
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR actual IS DISTINCT FROM ARRAY['bite_owner_push_devices','bite_owner_push_events','menu_categories','menu_items','order_financials','order_items','order_status_history','orders','platform_admins','restaurant_customers','restaurant_expenses','restaurant_members','restaurant_order_payment_summaries','restaurant_order_payments','restaurant_order_refunds','restaurant_settlements','restaurant_tables','restaurants']::text[]
 OR to_regprocedure('bite_partner_stage_private.owner_scope(uuid)') IS NULL
 OR to_regclass('public.bite_properties') IS NOT NULL
 OR to_regclass('public.bite_stays') IS NOT NULL THEN
  RAISE EXCEPTION 'Not the exact isolated Partner staging base; stop';
 END IF;
END $guard$;

CREATE TABLE "public"."bite_businesses" (
  "id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "name" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_businesses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_businesses FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_properties" (
  "id" uuid NOT NULL,
  "business_id" uuid NOT NULL,
  "origin_restaurant_id" uuid,
  "name" text NOT NULL,
  "business_type" text NOT NULL,
  "capabilities" text[] NOT NULL,
  "address" text NOT NULL,
  "phone" text NOT NULL,
  "timezone" text NOT NULL,
  "checkin_time" time without time zone NOT NULL,
  "checkout_time" time without time zone NOT NULL,
  "tax_profile" jsonb NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL,
  "hotel_policy" jsonb NOT NULL
);
ALTER TABLE public.bite_properties ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_properties FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_property_members" (
  "property_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "role" text NOT NULL,
  "active" boolean NOT NULL
);
ALTER TABLE public.bite_property_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_property_members FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_property_outlets" (
  "property_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL
);
ALTER TABLE public.bite_property_outlets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_property_outlets FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_rooms" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "number" text NOT NULL,
  "room_type" text NOT NULL,
  "floor" text NOT NULL,
  "nightly_rate" numeric(14,2),
  "adults" integer,
  "children" integer,
  "housekeeping" text NOT NULL,
  "status_note" text NOT NULL,
  "active" boolean NOT NULL,
  "do_not_disturb" boolean NOT NULL,
  "cleaning_requested" boolean NOT NULL
);
ALTER TABLE public.bite_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_rooms FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_guests" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "full_name" text NOT NULL,
  "phone" text NOT NULL,
  "country" text NOT NULL,
  "email" text NOT NULL,
  "address" text NOT NULL,
  "id_type" text NOT NULL,
  "id_last4" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "is_oci" boolean NOT NULL
);
ALTER TABLE public.bite_guests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_guests FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_booking_groups" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "name" text NOT NULL,
  "payer_guest_id" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_booking_groups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_booking_groups FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_stays" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "guest_id" uuid NOT NULL,
  "room_id" uuid NOT NULL,
  "group_id" uuid,
  "arrival" date NOT NULL,
  "departure" date NOT NULL,
  "adults" integer NOT NULL,
  "children" integer NOT NULL,
  "nightly_rate" numeric(14,2) NOT NULL,
  "room_tax_rate" numeric(6,3) NOT NULL,
  "status" text NOT NULL,
  "checked_in_at" timestamp with time zone,
  "checked_out_at" timestamp with time zone,
  "compliance_note" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "policy_snapshot" jsonb NOT NULL,
  "scheduled_arrival_at" timestamp with time zone,
  "standard_checkout_at" timestamp with time zone,
  "expected_checkout_at" timestamp with time zone,
  "late_fee_waived" boolean NOT NULL,
  "booking_source" text NOT NULL,
  "booking_reference" text NOT NULL,
  "register_number" bigint,
  "registration" jsonb,
  "arrival_time" time without time zone
);
ALTER TABLE public.bite_stays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_stays FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_guest_documents" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "guest_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "mime_type" text NOT NULL,
  "byte_size" integer NOT NULL,
  "object_path" text NOT NULL,
  "status" text NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "completed_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "subject_key" uuid
);
ALTER TABLE public.bite_guest_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_guest_documents FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_stay_compliance" (
  "stay_id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "travel_document_checked" boolean NOT NULL,
  "permission_checked" boolean NOT NULL,
  "record_retained_externally" boolean NOT NULL,
  "arrived_from" text NOT NULL,
  "previous_stay" text NOT NULL,
  "purpose" text NOT NULL,
  "next_destination" text NOT NULL,
  "arrival_reference" text NOT NULL,
  "arrival_reported_at" timestamp with time zone,
  "departure_reference" text NOT NULL,
  "departure_reported_at" timestamp with time zone,
  "updated_by" uuid NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_stay_compliance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_stay_compliance FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_folios" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "stay_id" uuid NOT NULL,
  "status" text NOT NULL,
  "invoice_number" text,
  "invoice_snapshot" jsonb,
  "settled_at" timestamp with time zone,
  "payer_split" jsonb,
  "checkout_policy" jsonb,
  "bill_tax_profile" jsonb
);
ALTER TABLE public.bite_folios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_folios FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_folio_entries" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "folio_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "category" text NOT NULL,
  "description" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "tax_amount" numeric(14,2) NOT NULL,
  "status" text NOT NULL,
  "method" text,
  "reference" text NOT NULL,
  "source_order_id" uuid,
  "reversal_of" uuid,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "service_from" date,
  "service_to" date,
  "unit_rate" numeric(14,2),
  "policy_tag" text,
  "tax_rate" numeric(6,3),
  "account_note" text NOT NULL
);
ALTER TABLE public.bite_folio_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_folio_entries FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_guest_folio_links" (
  "folio_id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "token_hash" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_guest_folio_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_guest_folio_links FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."bite_service_tasks" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "room_id" uuid NOT NULL,
  "stay_id" uuid,
  "order_id" uuid,
  "status" text NOT NULL,
  "assigned_to" uuid,
  "note" text NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_service_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_service_tasks FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE "public"."bite_businesses" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_businesses" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_businesses" ADD CONSTRAINT "bite_businesses_name_check" CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 120);
ALTER TABLE "public"."bite_businesses" ADD CONSTRAINT "bite_businesses_owner_id_key" UNIQUE (owner_id);
ALTER TABLE "public"."bite_businesses" ADD CONSTRAINT "bite_businesses_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_properties" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_properties" ALTER COLUMN "address" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_properties" ALTER COLUMN "phone" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_properties" ALTER COLUMN "timezone" SET DEFAULT 'Asia/Kolkata'::text;
ALTER TABLE "public"."bite_properties" ALTER COLUMN "checkin_time" SET DEFAULT '12:00:00'::time without time zone;
ALTER TABLE "public"."bite_properties" ALTER COLUMN "checkout_time" SET DEFAULT '11:00:00'::time without time zone;
ALTER TABLE "public"."bite_properties" ALTER COLUMN "tax_profile" SET DEFAULT '{"reviewed": false}'::jsonb;
ALTER TABLE "public"."bite_properties" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_properties" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."bite_properties" ALTER COLUMN "hotel_policy" SET DEFAULT '{"reviewed": false}'::jsonb;
ALTER TABLE "public"."bite_properties" ADD CONSTRAINT "bite_properties_business_type_check" CHECK (business_type = ANY (ARRAY['restaurant'::text, 'hotel'::text, 'hybrid'::text]));
ALTER TABLE "public"."bite_properties" ADD CONSTRAINT "bite_properties_name_check" CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 120);
ALTER TABLE "public"."bite_properties" ADD CONSTRAINT "bite_properties_origin_restaurant_id_key" UNIQUE (origin_restaurant_id);
ALTER TABLE "public"."bite_properties" ADD CONSTRAINT "bite_properties_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_properties" ADD CONSTRAINT "bite_properties_timezone_check" CHECK (timezone = 'Asia/Kolkata'::text);
ALTER TABLE "public"."bite_property_members" ALTER COLUMN "active" SET DEFAULT true;
ALTER TABLE "public"."bite_property_members" ADD CONSTRAINT "bite_property_members_pkey" PRIMARY KEY (property_id, user_id);
ALTER TABLE "public"."bite_property_members" ADD CONSTRAINT "bite_property_members_role_check" CHECK (role = ANY (ARRAY['owner'::text, 'manager'::text, 'receptionist'::text, 'cashier'::text, 'housekeeping'::text, 'accountant'::text]));
ALTER TABLE "public"."bite_property_outlets" ADD CONSTRAINT "bite_property_outlets_pkey" PRIMARY KEY (property_id, restaurant_id);
ALTER TABLE "public"."bite_property_outlets" ADD CONSTRAINT "bite_property_outlets_restaurant_id_key" UNIQUE (restaurant_id);
ALTER TABLE "public"."bite_rooms" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_rooms" ALTER COLUMN "floor" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_rooms" ALTER COLUMN "housekeeping" SET DEFAULT 'ready'::text;
ALTER TABLE "public"."bite_rooms" ALTER COLUMN "status_note" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_rooms" ALTER COLUMN "active" SET DEFAULT true;
ALTER TABLE "public"."bite_rooms" ALTER COLUMN "do_not_disturb" SET DEFAULT false;
ALTER TABLE "public"."bite_rooms" ALTER COLUMN "cleaning_requested" SET DEFAULT false;
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_adults_check" CHECK (adults >= 1 AND adults <= 20);
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_children_check" CHECK (children >= 0 AND children <= 20);
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_housekeeping_check" CHECK (housekeeping = ANY (ARRAY['ready'::text, 'dirty'::text, 'cleaning'::text, 'blocked'::text]));
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_nightly_rate_check" CHECK (nightly_rate >= 0::numeric AND nightly_rate <= 999999999999.99);
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_number_check" CHECK (length(TRIM(BOTH FROM number)) >= 1 AND length(TRIM(BOTH FROM number)) <= 20);
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_property_id_id_key" UNIQUE (property_id, id);
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_property_id_number_key" UNIQUE (property_id, number);
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_room_type_check" CHECK (length(TRIM(BOTH FROM room_type)) >= 1 AND length(TRIM(BOTH FROM room_type)) <= 60);
ALTER TABLE "public"."bite_guests" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_guests" ALTER COLUMN "country" SET DEFAULT 'India'::text;
ALTER TABLE "public"."bite_guests" ALTER COLUMN "email" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_guests" ALTER COLUMN "address" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_guests" ALTER COLUMN "id_type" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_guests" ALTER COLUMN "id_last4" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_guests" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_guests" ALTER COLUMN "is_oci" SET DEFAULT false;
ALTER TABLE "public"."bite_guests" ADD CONSTRAINT "bite_guests_country_check" CHECK (length(country) >= 1 AND length(country) <= 60);
ALTER TABLE "public"."bite_guests" ADD CONSTRAINT "bite_guests_full_name_check" CHECK (length(TRIM(BOTH FROM full_name)) >= 1 AND length(TRIM(BOTH FROM full_name)) <= 120);
ALTER TABLE "public"."bite_guests" ADD CONSTRAINT "bite_guests_id_last4_check" CHECK (length(id_last4) <= 4);
ALTER TABLE "public"."bite_guests" ADD CONSTRAINT "bite_guests_id_type_check" CHECK (length(id_type) <= 40);
ALTER TABLE "public"."bite_guests" ADD CONSTRAINT "bite_guests_phone_check" CHECK (length(phone) >= 7 AND length(phone) <= 20);
ALTER TABLE "public"."bite_guests" ADD CONSTRAINT "bite_guests_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_guests" ADD CONSTRAINT "bite_guests_property_id_id_key" UNIQUE (property_id, id);
ALTER TABLE "public"."bite_booking_groups" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_booking_groups" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_booking_groups" ADD CONSTRAINT "bite_booking_groups_name_check" CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 120);
ALTER TABLE "public"."bite_booking_groups" ADD CONSTRAINT "bite_booking_groups_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_booking_groups" ADD CONSTRAINT "bite_booking_groups_property_id_id_key" UNIQUE (property_id, id);
ALTER TABLE "public"."bite_stays" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_stays" ALTER COLUMN "children" SET DEFAULT 0;
ALTER TABLE "public"."bite_stays" ALTER COLUMN "room_tax_rate" SET DEFAULT 0;
ALTER TABLE "public"."bite_stays" ALTER COLUMN "status" SET DEFAULT 'reserved'::text;
ALTER TABLE "public"."bite_stays" ALTER COLUMN "compliance_note" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_stays" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_stays" ALTER COLUMN "policy_snapshot" SET DEFAULT '{"reviewed": false}'::jsonb;
ALTER TABLE "public"."bite_stays" ALTER COLUMN "late_fee_waived" SET DEFAULT false;
ALTER TABLE "public"."bite_stays" ALTER COLUMN "booking_source" SET DEFAULT 'walk_in'::text;
ALTER TABLE "public"."bite_stays" ALTER COLUMN "booking_reference" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_adults_check" CHECK (adults >= 1 AND adults <= 20);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_booking_reference_check" CHECK (length(booking_reference) <= 120);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_booking_source_check" CHECK (booking_source = ANY (ARRAY['walk_in'::text, 'phone'::text, 'external_booking'::text]));
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_check" CHECK (departure > arrival);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_children_check" CHECK (children >= 0 AND children <= 20);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_nightly_rate_check" CHECK (nightly_rate >= 0::numeric AND nightly_rate <= 999999999999.99);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_property_id_id_key" UNIQUE (property_id, id);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_room_tax_rate_check" CHECK (room_tax_rate >= 0::numeric AND room_tax_rate <= 100::numeric);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_status_check" CHECK (status = ANY (ARRAY['reserved'::text, 'in_house'::text, 'checked_out'::text, 'cancelled'::text, 'no_show'::text]));
ALTER TABLE "public"."bite_guest_documents" ALTER COLUMN "status" SET DEFAULT 'pending'::text;
ALTER TABLE "public"."bite_guest_documents" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_byte_size_check" CHECK (byte_size >= 1 AND byte_size <= 4194304);
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_check" CHECK (object_path = (((((property_id::text || '/'::text) || guest_id::text) || '/'::text) || id::text) ||
CASE mime_type
    WHEN 'image/jpeg'::text THEN '.jpg'::text
    WHEN 'image/png'::text THEN '.png'::text
    ELSE '.pdf'::text
END));
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_kind_check" CHECK (kind = ANY (ARRAY['masked_id'::text, 'travel_record'::text, 'supporting_record'::text]));
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_mime_type_check" CHECK (mime_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'application/pdf'::text]));
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_object_path_key" UNIQUE (object_path);
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'ready'::text, 'deleted'::text]));
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "travel_document_checked" SET DEFAULT false;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "permission_checked" SET DEFAULT false;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "record_retained_externally" SET DEFAULT false;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "arrived_from" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "previous_stay" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "purpose" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "next_destination" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "arrival_reference" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "departure_reference" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_stay_compliance" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."bite_stay_compliance" ADD CONSTRAINT "bite_stay_compliance_pkey" PRIMARY KEY (stay_id);
ALTER TABLE "public"."bite_folios" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_folios" ALTER COLUMN "status" SET DEFAULT 'open'::text;
ALTER TABLE "public"."bite_folios" ADD CONSTRAINT "bite_folios_invoice_number_key" UNIQUE (invoice_number);
ALTER TABLE "public"."bite_folios" ADD CONSTRAINT "bite_folios_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_folios" ADD CONSTRAINT "bite_folios_property_id_id_key" UNIQUE (property_id, id);
ALTER TABLE "public"."bite_folios" ADD CONSTRAINT "bite_folios_status_check" CHECK (status = ANY (ARRAY['open'::text, 'settled'::text]));
ALTER TABLE "public"."bite_folios" ADD CONSTRAINT "bite_folios_stay_id_key" UNIQUE (stay_id);
ALTER TABLE "public"."bite_folio_entries" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_folio_entries" ALTER COLUMN "tax_amount" SET DEFAULT 0;
ALTER TABLE "public"."bite_folio_entries" ALTER COLUMN "status" SET DEFAULT 'confirmed'::text;
ALTER TABLE "public"."bite_folio_entries" ALTER COLUMN "reference" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_folio_entries" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_folio_entries" ALTER COLUMN "account_note" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_account_note_check" CHECK (length(account_note) <= 80);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_amount_check" CHECK (amount > 0::numeric AND amount <= 999999999999.99);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_category_check" CHECK (category = ANY (ARRAY['room'::text, 'incidental'::text, 'food'::text, 'payment'::text, 'deposit'::text]));
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_description_check" CHECK (length(TRIM(BOTH FROM description)) >= 1 AND length(TRIM(BOTH FROM description)) <= 250);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_kind_check" CHECK (kind = ANY (ARRAY['charge'::text, 'discount'::text, 'reversal'::text, 'payment'::text, 'advance'::text, 'refund'::text, 'deposit_hold'::text, 'deposit_return'::text, 'deposit_apply'::text]));
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_method_check" CHECK (method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_reference_check" CHECK (length(reference) <= 100);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_reversal_of_key" UNIQUE (reversal_of);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_source_order_id_key" UNIQUE (source_order_id);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'void'::text]));
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_tax_amount_check" CHECK (tax_amount >= 0::numeric AND tax_amount <= 999999999999.99);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_tax_rate_check" CHECK (tax_rate >= 0::numeric AND tax_rate <= 100::numeric);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_room_allocation_valid" CHECK (service_from IS NULL AND service_to IS NULL AND unit_rate IS NULL OR service_from IS NOT NULL AND service_to IS NOT NULL AND unit_rate IS NOT NULL AND category = 'room'::text AND service_to > service_from AND unit_rate >= 0::numeric AND unit_rate <= 999999999999.99);
ALTER TABLE "public"."bite_guest_folio_links" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_guest_folio_links" ADD CONSTRAINT "bite_guest_folio_links_pkey" PRIMARY KEY (folio_id);
ALTER TABLE "public"."bite_guest_folio_links" ADD CONSTRAINT "bite_guest_folio_links_token_hash_check" CHECK (token_hash ~ '^[a-f0-9]{64}$'::text);
ALTER TABLE "public"."bite_guest_folio_links" ADD CONSTRAINT "bite_guest_folio_links_token_hash_key" UNIQUE (token_hash);
ALTER TABLE "public"."bite_service_tasks" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_service_tasks" ALTER COLUMN "status" SET DEFAULT 'requested'::text;
ALTER TABLE "public"."bite_service_tasks" ALTER COLUMN "note" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_service_tasks" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_service_tasks" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_kind_check" CHECK (kind = ANY (ARRAY['cleaning'::text, 'room_service'::text]));
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_note_check" CHECK (length(note) <= 250);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_order_id_key" UNIQUE (order_id);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_status_check" CHECK (status = ANY (ARRAY['requested'::text, 'assigned'::text, 'in_progress'::text, 'ready'::text, 'completed'::text, 'cancelled'::text]));

ALTER TABLE "public"."bite_businesses" ADD CONSTRAINT "bite_businesses_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_properties" ADD CONSTRAINT "bite_properties_business_id_fkey" FOREIGN KEY (business_id) REFERENCES bite_businesses(id);
ALTER TABLE "public"."bite_properties" ADD CONSTRAINT "bite_properties_origin_restaurant_id_fkey" FOREIGN KEY (origin_restaurant_id) REFERENCES restaurants(id);
ALTER TABLE "public"."bite_property_members" ADD CONSTRAINT "bite_property_members_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_property_members" ADD CONSTRAINT "bite_property_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_property_outlets" ADD CONSTRAINT "bite_property_outlets_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_property_outlets" ADD CONSTRAINT "bite_property_outlets_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id);
ALTER TABLE "public"."bite_rooms" ADD CONSTRAINT "bite_rooms_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_guests" ADD CONSTRAINT "bite_guests_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_booking_groups" ADD CONSTRAINT "bite_booking_groups_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_booking_groups" ADD CONSTRAINT "bite_booking_groups_property_id_payer_guest_id_fkey" FOREIGN KEY (property_id, payer_guest_id) REFERENCES bite_guests(property_id, id);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_property_id_group_id_fkey" FOREIGN KEY (property_id, group_id) REFERENCES bite_booking_groups(property_id, id);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_property_id_guest_id_fkey" FOREIGN KEY (property_id, guest_id) REFERENCES bite_guests(property_id, id);
ALTER TABLE "public"."bite_stays" ADD CONSTRAINT "bite_stays_property_id_room_id_fkey" FOREIGN KEY (property_id, room_id) REFERENCES bite_rooms(property_id, id);
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_guest_documents" ADD CONSTRAINT "bite_guest_documents_property_id_guest_id_fkey" FOREIGN KEY (property_id, guest_id) REFERENCES bite_guests(property_id, id);
ALTER TABLE "public"."bite_stay_compliance" ADD CONSTRAINT "bite_stay_compliance_property_id_stay_id_fkey" FOREIGN KEY (property_id, stay_id) REFERENCES bite_stays(property_id, id);
ALTER TABLE "public"."bite_stay_compliance" ADD CONSTRAINT "bite_stay_compliance_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_folios" ADD CONSTRAINT "bite_folios_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_folios" ADD CONSTRAINT "bite_folios_property_id_stay_id_fkey" FOREIGN KEY (property_id, stay_id) REFERENCES bite_stays(property_id, id);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_property_id_folio_id_fkey" FOREIGN KEY (property_id, folio_id) REFERENCES bite_folios(property_id, id);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_reversal_of_fkey" FOREIGN KEY (reversal_of) REFERENCES bite_folio_entries(id);
ALTER TABLE "public"."bite_folio_entries" ADD CONSTRAINT "bite_folio_entries_source_order_id_fkey" FOREIGN KEY (source_order_id) REFERENCES orders(id);
ALTER TABLE "public"."bite_guest_folio_links" ADD CONSTRAINT "bite_guest_folio_links_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_guest_folio_links" ADD CONSTRAINT "bite_guest_folio_links_property_id_folio_id_fkey" FOREIGN KEY (property_id, folio_id) REFERENCES bite_folios(property_id, id);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_assigned_to_fkey" FOREIGN KEY (assigned_to) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_property_id_room_id_fkey" FOREIGN KEY (property_id, room_id) REFERENCES bite_rooms(property_id, id);
ALTER TABLE "public"."bite_service_tasks" ADD CONSTRAINT "bite_service_tasks_property_id_stay_id_fkey" FOREIGN KEY (property_id, stay_id) REFERENCES bite_stays(property_id, id);

CREATE INDEX bite_folio_entries_scope ON public.bite_folio_entries USING btree (property_id, folio_id, created_at);
CREATE UNIQUE INDEX bite_folio_policy_once ON public.bite_folio_entries USING btree (folio_id, policy_tag) WHERE (policy_tag IS NOT NULL);
CREATE INDEX bite_guest_documents_guest ON public.bite_guest_documents USING btree (property_id, guest_id, created_at DESC);
CREATE INDEX bite_guests_phone ON public.bite_guests USING btree (property_id, phone);
CREATE INDEX bite_property_members_user ON public.bite_property_members USING btree (user_id, property_id) WHERE active;
CREATE UNIQUE INDEX bite_cleaning_task_active ON public.bite_service_tasks USING btree (property_id, room_id, COALESCE(stay_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE ((kind = 'cleaning'::text) AND (status <> ALL (ARRAY['completed'::text, 'cancelled'::text])));
CREATE INDEX bite_service_tasks_scope ON public.bite_service_tasks USING btree (property_id, status, created_at);
CREATE UNIQUE INDEX bite_stay_register_number ON public.bite_stays USING btree (property_id, register_number) WHERE (register_number IS NOT NULL);
CREATE INDEX bite_stays_room_dates ON public.bite_stays USING btree (property_id, room_id, arrival, departure) WHERE (status = ANY (ARRAY['reserved'::text, 'in_house'::text]));
DO $post$
DECLARE t text; c_oid oid; n bigint;
BEGIN
 FOREACH t IN ARRAY ARRAY['bite_businesses','bite_properties','bite_property_members','bite_property_outlets','bite_rooms','bite_guests','bite_booking_groups','bite_stays','bite_guest_documents','bite_stay_compliance','bite_folios','bite_folio_entries','bite_guest_folio_links','bite_service_tasks']::text[] LOOP
  SELECT c.oid INTO c_oid FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
  WHERE ns.nspname='public' AND c.relname=t AND c.relkind='r' AND c.relrowsecurity;
  IF c_oid IS NULL THEN RAISE EXCEPTION 'Required protected table missing'; END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ('anon'::name),('authenticated'::name),('service_role'::name)) r(role_name)
       WHERE has_table_privilege(r.role_name,c_oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
          OR has_any_column_privilege(r.role_name,c_oid,'SELECT,INSERT,UPDATE,REFERENCES')) THEN
    RAISE EXCEPTION 'Unexpected API table access';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t)
    OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid=c_oid AND NOT tgisinternal)
    OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=c_oid AND NOT convalidated) THEN
    RAISE EXCEPTION 'Unexpected policy/trigger or unvalidated constraint';
  END IF;
  EXECUTE format('SELECT count(*) FROM public.%I',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Unexpected data'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_constraint WHERE contype='f' AND convalidated AND conrelid IN
  (SELECT c.oid FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
    WHERE ns.nspname='public' AND c.relname=ANY(ARRAY['bite_businesses','bite_properties','bite_property_members','bite_property_outlets','bite_rooms','bite_guests','bite_booking_groups','bite_stays','bite_guest_documents','bite_stay_compliance','bite_folios','bite_folio_entries','bite_guest_folio_links','bite_service_tasks']::text[])))<>34 THEN
    RAISE EXCEPTION 'Foreign key count mismatch';
 END IF;
END $post$;
COMMIT;
