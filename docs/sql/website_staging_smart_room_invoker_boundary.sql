-- CLOSED BITE QA STAGING ONLY. Keep the reviewed bearer authorization unchanged.
-- Move only the three intentionally public token RPCs behind a non-exposed
-- minimal schema; no access to the canonical private/Owner schema or tables.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='90s';
DO $g$
BEGIN
 IF to_regnamespace('bite_website_guest_private') IS NOT NULL
 OR to_regclass('private.bite_room_guest_sessions') IS NULL
 OR to_regprocedure('bite_partner_stage_private.website_room_guest_issue(uuid,uuid)') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM private.bite_room_guest_sessions)
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR onboarding_status='approved')
 OR has_schema_privilege('anon','private','USAGE')
 OR has_schema_privilege('anon','bite_partner_stage_private','USAGE')
 THEN RAISE EXCEPTION 'Not isolated expected predecessor'; END IF;
END $g$;
CREATE SCHEMA bite_website_guest_private;
REVOKE ALL ON SCHEMA bite_website_guest_private FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION bite_website_guest_private.room_view(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $s$ SELECT private.bite_room_guest_view_v1(p_token) $s$;
CREATE FUNCTION bite_website_guest_private.room_quote(p_token text,p_restaurant uuid,p_lines jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $s$ SELECT private.bite_room_guest_quote_v1(p_token,p_restaurant,p_lines) $s$;
CREATE FUNCTION bite_website_guest_private.room_entry(p_room uuid,p_token text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $s$ SELECT private.bite_room_guest_entry_v1(p_room,p_token) $s$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA bite_website_guest_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA bite_website_guest_private TO anon,authenticated;
GRANT EXECUTE ON FUNCTION bite_website_guest_private.room_view(text),bite_website_guest_private.room_quote(text,uuid,jsonb),bite_website_guest_private.room_entry(uuid,text) TO anon,authenticated;
CREATE OR REPLACE FUNCTION public.bite_room_guest_view_v1(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_website_guest_private.room_view(p_token) $s$;
CREATE OR REPLACE FUNCTION public.bite_room_guest_quote_v1(p_token text,p_restaurant uuid,p_lines jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_website_guest_private.room_quote(p_token,p_restaurant,p_lines) $s$;
CREATE OR REPLACE FUNCTION public.bite_room_guest_entry_v1(p_room uuid,p_token text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_website_guest_private.room_entry(p_room,p_token) $s$;
REVOKE ALL ON FUNCTION public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb),public.bite_room_guest_entry_v1(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb),public.bite_room_guest_entry_v1(uuid,text) TO anon,authenticated;
DO $verify$
DECLARE actor uuid; sid uuid; claims jsonb; pid uuid; rid uuid; gid uuid; stayid uuid; token text; d date:=(now() AT TIME ZONE 'Asia/Kolkata')::date; v jsonb; role_name text;
BEGIN
 SELECT i.user_id,s.id INTO STRICT actor,sid FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 BEGIN
  claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')));
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.bite_create_property('ROLLBACK ONLY - guest wrapper','hotel',gen_random_uuid()) INTO pid;
  SELECT (public.bite_property_command(pid,'room_save',jsonb_build_object('number','QA-W1','room_type','QA','nightly_rate',100,'adults',2,'children',0),gen_random_uuid())->>'id')::uuid INTO rid;
  SELECT (public.bite_property_command(pid,'guest_save',jsonb_build_object('full_name','ROLLBACK ONLY','phone','0000000000','country','India'),gen_random_uuid())->>'id')::uuid INTO gid;
  EXECUTE 'SET LOCAL ROLE NONE';
  INSERT INTO public.bite_stays(property_id,guest_id,room_id,arrival,departure,adults,nightly_rate,status,checked_in_at,scheduled_arrival_at,room_occupied_from,expected_checkout_at)
  VALUES(pid,gid,rid,d,d+1,1,100,'in_house',now()-interval '1 hour',now()-interval '1 hour',now()-interval '1 hour',now()+interval '12 hours') RETURNING id INTO stayid;
  INSERT INTO public.bite_folios(property_id,stay_id) VALUES(pid,stayid);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.bite_room_guest_issue_v1(pid,stayid)->>'token' INTO token;
  EXECUTE 'SET LOCAL ROLE NONE';
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
  PERFORM set_config('request.jwt.claim','{"role":"anon"}',true);
  EXECUTE 'SET LOCAL ROLE anon';
  IF NOT public.bite_room_guest_entry_v1(rid,token) THEN RAISE EXCEPTION 'Invoker entry regression'; END IF;
  SELECT public.bite_room_guest_view_v1(token) INTO v;
  IF v->>'room_number' IS DISTINCT FROM 'QA-W1' OR v->>'food_enabled' IS DISTINCT FROM 'false' OR v ?| ARRAY['guest_id','stay_id','folio_id','token_hash'] THEN RAISE EXCEPTION 'Invoker view regression'; END IF;
  BEGIN PERFORM public.bite_room_guest_view_v1(repeat('0',64)); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Invalid token accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_room_guest_quote_v1(token,gen_random_uuid(),'[]'); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Unrelated quote accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  RAISE EXCEPTION USING ERRCODE='BX009',MESSAGE='New guest invoker wrapper verified; rollback only';
 EXCEPTION WHEN SQLSTATE 'BX009' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM private.bite_room_guest_sessions) OR EXISTS(SELECT 1 FROM public.bite_stays)
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='bite_website_guest_private')<>3
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='bite_website_guest_private')
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('bite_room_guest_view_v1','bite_room_guest_quote_v1','bite_room_guest_entry_v1') AND p.prosecdef)
 OR has_schema_privilege('anon','private','USAGE') OR has_schema_privilege('authenticated','private','USAGE')
 OR has_schema_privilege('anon','bite_partner_stage_private','USAGE')
 OR has_schema_privilege('anon','bite_website_guest_private','CREATE') OR has_schema_privilege('authenticated','bite_website_guest_private','CREATE')
 THEN RAISE EXCEPTION 'Unsafe guest wrapper boundary'; END IF;
END $verify$;
NOTIFY pgrst,'reload schema';
COMMIT;
