-- Existing CLOSED BITE QA staging only. Basic onboarding menu for a new
-- pending application. Not Professional POS issuance, public menu or publication.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='90s';
SET LOCAL search_path=public,pg_catalog;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.website_outlet_application(uuid,jsonb,uuid)') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_outlet_applications)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR onboarding_status='approved')
 OR to_regclass('public.bite_operation_audit') IS NOT NULL
 OR has_any_column_privilege('authenticated','public.menu_items','INSERT,UPDATE')
 OR has_any_column_privilege('authenticated','public.menu_categories','INSERT,UPDATE')
 OR has_table_privilege('authenticated','public.menu_items','DELETE')
 OR has_table_privilege('authenticated','public.menu_categories','DELETE')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('menu_items','menu_categories'))<>2
 THEN RAISE EXCEPTION 'Unexpected predecessor'; END IF;
END $guard$;
CREATE TABLE "public"."bite_operation_audit" (
  "id" uuid NOT NULL,
  "actor_id" uuid,
  "action" text NOT NULL,
  "entity_id" uuid,
  "detail" jsonb NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE "public"."bite_operation_audit" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_operation_audit" ALTER COLUMN "detail" SET DEFAULT '{}'::jsonb;
ALTER TABLE "public"."bite_operation_audit" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_operation_audit" ADD CONSTRAINT "bite_operation_audit_pkey" PRIMARY KEY (id);
CREATE INDEX bite_operation_audit_actor_idx ON public.bite_operation_audit USING btree (actor_id);
CREATE INDEX bite_operation_audit_outlet ON public.bite_operation_audit USING btree (COALESCE(((detail -> 'after'::text) ->> 'restaurant_id'::text), ((detail -> 'before'::text) ->> 'restaurant_id'::text)), created_at DESC);
CREATE INDEX bite_operation_audit_timeline ON public.bite_operation_audit USING btree (created_at DESC, id);
ALTER TABLE "public"."bite_operation_audit" ADD CONSTRAINT "bite_operation_audit_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_operation_audit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."bite_operation_audit" NO FORCE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.bite_audit_control_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare row_data jsonb;
begin
 row_data:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail) values(auth.uid(),tg_table_name||':'||tg_op,coalesce((row_data->>'id')::uuid,(row_data->>'customer_id')::uuid,(row_data->>'restaurant_id')::uuid),jsonb_build_object('table',tg_table_name,'before',case when tg_op='INSERT' then null else to_jsonb(old) end,'after',case when tg_op='DELETE' then null else to_jsonb(new) end));
 if tg_op='DELETE' then return old;end if;return new;
end $function$;
REVOKE ALL ON TABLE public.bite_operation_audit FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bite_audit_control_change() FROM PUBLIC,anon,authenticated,service_role;

-- Deny all unless the existing verified staging Owner session owns the actual
-- pending property application and its outlet. No permissions over the original
-- Partner QA restaurant or over an approved/published/linked outlet.
CREATE FUNCTION bite_partner_stage_private.website_pending_menu_scope(p_restaurant uuid,p_category uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
DECLARE pid uuid;
BEGIN
 IF auth.uid() IS NULL OR p_restaurant IS NULL THEN RETURN false; END IF;
 SELECT a.property_id INTO pid FROM public.bite_outlet_applications a
 JOIN public.restaurants r ON r.id=a.restaurant_id
 WHERE a.restaurant_id=p_restaurant AND a.submitted_by=auth.uid()
 AND r.onboarding_status='pending' AND r.status='Lead added' AND NOT r.is_published
 AND EXISTS(SELECT 1 FROM public.restaurant_members m WHERE m.restaurant_id=r.id AND m.user_id=auth.uid() AND m.role='owner')
 AND NOT EXISTS(SELECT 1 FROM bite_partner_stage_private.website_owner_identity i WHERE i.restaurant_id=r.id)
 AND NOT EXISTS(SELECT 1 FROM public.bite_property_outlets o WHERE o.restaurant_id=r.id);
 IF pid IS NULL THEN RETURN false; END IF;
 BEGIN
  PERFORM bite_partner_stage_private.website_outlet_scope(pid);
 EXCEPTION WHEN insufficient_privilege THEN RETURN false;
 END;
 RETURN p_category IS NULL OR EXISTS(SELECT 1 FROM public.menu_categories c WHERE c.id=p_category AND c.restaurant_id=p_restaurant);
END $s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_pending_menu_scope(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_pending_menu_scope(uuid,uuid) TO authenticated;
-- Additional locked transaction-time validation; no arbitrary tenant moves,
-- timestamps supplied by clients, or cross-restaurant category IDs.
CREATE FUNCTION bite_partner_stage_private.website_pending_menu_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
DECLARE pid uuid; cat uuid;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'authenticated' THEN RETURN new; END IF;
 IF TG_OP='UPDATE' AND new.restaurant_id IS DISTINCT FROM old.restaurant_id THEN RAISE EXCEPTION 'Restaurant scope is immutable' USING errcode='42501'; END IF;
 cat:=CASE WHEN TG_TABLE_NAME='menu_items' THEN nullif(to_jsonb(new)->>'category_id','')::uuid ELSE NULL END;
 IF NOT bite_partner_stage_private.website_pending_menu_scope(new.restaurant_id,cat) THEN RAISE EXCEPTION 'Pending application menu access denied' USING errcode='42501'; END IF;
 SELECT property_id INTO STRICT pid FROM public.bite_outlet_applications WHERE restaurant_id=new.restaurant_id;
 PERFORM 1 FROM public.bite_properties WHERE id=pid FOR UPDATE;
 PERFORM 1 FROM public.restaurants WHERE id=new.restaurant_id FOR UPDATE;
 IF NOT bite_partner_stage_private.website_pending_menu_scope(new.restaurant_id,cat) THEN RAISE EXCEPTION 'Menu scope changed' USING errcode='42501'; END IF;
 IF length(btrim(new.name)) NOT BETWEEN 1 AND 120 OR new.sort_order NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid menu name or sort order' USING errcode='22023'; END IF;
 IF TG_TABLE_NAME='menu_items' THEN
  IF (to_jsonb(new)->>'price')::numeric<0 OR (to_jsonb(new)->>'price') IN ('NaN','Infinity','-Infinity')
  OR length(coalesce(to_jsonb(new)->>'description',''))>2000
  OR nullif(to_jsonb(new)->>'image_url','') IS NOT NULL THEN RAISE EXCEPTION 'Basic pending menu supports valid prices and text; image upload still gated' USING errcode='22023'; END IF;
  new.updated_at:=now();
 END IF;
 RETURN new;
END $s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_pending_menu_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER website_pending_menu_guard BEFORE INSERT OR UPDATE ON public.menu_items FOR EACH ROW EXECUTE FUNCTION bite_partner_stage_private.website_pending_menu_guard();
CREATE TRIGGER website_pending_menu_guard BEFORE INSERT OR UPDATE ON public.menu_categories FOR EACH ROW EXECUTE FUNCTION bite_partner_stage_private.website_pending_menu_guard();
-- Existing canonical audit record, source once per new menu write.
CREATE TRIGGER bite_property_operation_audit AFTER INSERT OR UPDATE ON public.menu_items FOR EACH ROW EXECUTE FUNCTION public.bite_audit_control_change();
CREATE TRIGGER bite_property_operation_audit AFTER INSERT OR UPDATE ON public.menu_categories FOR EACH ROW EXECUTE FUNCTION public.bite_audit_control_change();

CREATE POLICY website_pending_category_insert ON public.menu_categories FOR INSERT TO authenticated WITH CHECK (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,NULL));
CREATE POLICY website_pending_category_insert_boundary ON public.menu_categories AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,NULL));
CREATE POLICY website_pending_category_update ON public.menu_categories FOR UPDATE TO authenticated USING (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,NULL)) WITH CHECK (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,NULL));
CREATE POLICY website_pending_category_update_boundary ON public.menu_categories AS RESTRICTIVE FOR UPDATE TO authenticated USING (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,NULL)) WITH CHECK (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,NULL));
CREATE POLICY website_pending_item_insert ON public.menu_items FOR INSERT TO authenticated WITH CHECK (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,category_id));
CREATE POLICY website_pending_item_insert_boundary ON public.menu_items AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,category_id));
CREATE POLICY website_pending_item_update ON public.menu_items FOR UPDATE TO authenticated USING (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,category_id)) WITH CHECK (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,category_id));
CREATE POLICY website_pending_item_update_boundary ON public.menu_items AS RESTRICTIVE FOR UPDATE TO authenticated USING (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,category_id)) WITH CHECK (bite_partner_stage_private.website_pending_menu_scope(restaurant_id,category_id));
-- The existing web form sends restaurant_id unchanged on edit and updated_at;
-- the trigger prevents tenant changes and supplies server timestamp.
GRANT INSERT(restaurant_id,name,sort_order,is_active), UPDATE(restaurant_id,name,sort_order,is_active) ON public.menu_categories TO authenticated;
GRANT INSERT(restaurant_id,category_id,name,price,description,image_url,is_vegetarian,dietary_type,is_kids_choice,is_available,sort_order,updated_at),
 UPDATE(restaurant_id,category_id,name,price,description,image_url,is_vegetarian,dietary_type,is_kids_choice,is_available,sort_order,updated_at) ON public.menu_items TO authenticated;

DO $verify$
DECLARE actor uuid; sid uuid; qa uuid; claims jsonb; pid uuid; pid2 uuid; rid uuid; rid2 uuid; cat uuid; cat2 uuid; item uuid; wrong uuid:=gen_random_uuid(); v jsonb; n integer; orig_menu bigint; orig_cat bigint;
BEGIN
 SELECT i.user_id,i.restaurant_id,s.id INTO STRICT actor,qa,sid FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 SELECT count(*) INTO orig_menu FROM public.menu_items;
 SELECT count(*) INTO orig_cat FROM public.menu_categories;
 BEGIN
  claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')));
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  -- New scenario setup, not re-running old application assertions.
  SELECT public.bite_create_property('ROLLBACK ONLY - menu A','restaurant',gen_random_uuid()) INTO pid;
  SELECT public.bite_create_property('ROLLBACK ONLY - menu B','restaurant',gen_random_uuid()) INTO pid2;
  SELECT (public.bite_property_command(pid,'outlet_application',jsonb_build_object('name','QA menu A','city','QA','address','QA rollback address','phone','0000000000'),gen_random_uuid())->>'id')::uuid INTO rid;
  SELECT (public.bite_property_command(pid2,'outlet_application',jsonb_build_object('name','QA menu B','city','QA','address','QA rollback address','phone','0000000000'),gen_random_uuid())->>'id')::uuid INTO rid2;
  INSERT INTO public.menu_categories(restaurant_id,name,sort_order) VALUES(rid,'QA rollback category',0) RETURNING id INTO cat;
  INSERT INTO public.menu_categories(restaurant_id,name,sort_order) VALUES(rid2,'QA rollback other category',0) RETURNING id INTO cat2;
  INSERT INTO public.menu_items(restaurant_id,category_id,name,price,is_available,dietary_type,is_vegetarian,image_url,updated_at)
  VALUES(rid,cat,'QA rollback item',50,true,'veg',true,NULL,now()) RETURNING id INTO item;
  UPDATE public.menu_items SET restaurant_id=rid,price=55,is_available=false,updated_at=now() WHERE id=item AND restaurant_id=rid;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 OR NOT EXISTS(SELECT 1 FROM public.menu_items WHERE id=item AND price=55 AND NOT is_available) THEN RAISE EXCEPTION 'Existing web menu edit not confirmed'; END IF;
  BEGIN INSERT INTO public.menu_items(restaurant_id,category_id,name,price,is_vegetarian) VALUES(rid,cat2,'Forbidden category',50,true); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Cross-outlet category accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.menu_items SET restaurant_id=rid2,category_id=cat2 WHERE id=item; RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Menu moved to different outlet'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.menu_items(restaurant_id,name,price,is_vegetarian) VALUES(qa,'Forbidden old QA mutation',50,true); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Old QA menu write allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN DELETE FROM public.menu_items WHERE id=item; RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Delete allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_set(claims,'{session_id}',to_jsonb(wrong::text))::text,true);
  PERFORM set_config('request.jwt.claim',jsonb_set(claims,'{session_id}',to_jsonb(wrong::text))::text,true);
  BEGIN INSERT INTO public.menu_items(restaurant_id,name,price,is_vegetarian) VALUES(rid,'Forbidden revoked session',50,true); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Invalid session menu write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  IF (SELECT count(*) FROM public.menu_items)<>orig_menu+1 OR (SELECT count(*) FROM public.menu_categories)<>orig_cat+2
  OR (SELECT count(*) FROM public.bite_operation_audit WHERE actor_id=actor)<>4
  OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR onboarding_status='approved')
  OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
  THEN RAISE EXCEPTION 'Unexpected menu/audit/publication state'; END IF;
  RAISE EXCEPTION USING ERRCODE='BX007',MESSAGE='New pending menu Data API role workflow verified, rollback only';
 EXCEPTION WHEN SQLSTATE 'BX007' THEN NULL;
 END;
 IF (SELECT count(*) FROM public.menu_items)<>orig_menu OR (SELECT count(*) FROM public.menu_categories)<>orig_cat
 OR EXISTS(SELECT 1 FROM public.bite_operation_audit) OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_outlet_applications) OR (SELECT count(*) FROM public.restaurants)<>1
 THEN RAISE EXCEPTION 'Menu verification rows persisted'; END IF;
END $verify$;
DO $post$
BEGIN
 IF NOT has_column_privilege('authenticated','public.menu_items','price','INSERT')
 OR NOT has_column_privilege('authenticated','public.menu_items','price','UPDATE')
 OR has_column_privilege('authenticated','public.menu_items','id','UPDATE')
 OR has_any_column_privilege('anon','public.menu_items','INSERT,UPDATE')
 OR has_table_privilege('authenticated','public.menu_items','DELETE')
 OR has_table_privilege('authenticated','public.menu_categories','DELETE')
 OR has_table_privilege('authenticated','public.bite_operation_audit','SELECT,INSERT,UPDATE,DELETE')
 OR has_any_column_privilege('authenticated','public.bite_operation_audit','SELECT,INSERT,UPDATE,REFERENCES')
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.bite_operation_audit'::regclass)
 OR has_table_privilege('authenticated','public.orders','INSERT,UPDATE,DELETE')
 OR has_any_column_privilege('authenticated','public.orders','INSERT,UPDATE')
 THEN RAISE EXCEPTION 'Unexpected ACL'; END IF;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
